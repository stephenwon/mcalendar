// 파일마다 테스트보다 먼저 실행된다 (vitest.config.js의 setupFiles). 테스트가 함수를 import하기도 한다.
import { SignJWT } from 'jose';

const url = process.env.DATABASE_URL_TEST;
if (!URL.canParse(url) || !new URL(url).pathname.endsWith('_test')) {
  throw new Error('DATABASE_URL_TEST의 DB 이름은 _test로 끝나야 합니다.');
}
process.env.DATABASE_URL = url;
// 위의 대입보다 먼저 import하면 개발 DB에 접속한다
const { pool } = await import('../src/db.js');
const { config } = await import('../src/config.js');

// DB를 쓰는 테스트 파일이 직접 beforeEach로 건다
export async function resetDatabase() {
  const { rows } = await pool.query('SELECT current_database() AS name');
  if (!rows[0].name.endsWith('_test')) {
    throw new Error('접속한 DB의 이름이 _test로 끝나지 않아 비우지 않습니다.');
  }
  // 모든 테이블이 외래 키로 users에 이어진다
  await pool.query('TRUNCATE users RESTART IDENTITY CASCADE');
}

async function insertId(sql, values) {
  const { rows } = await pool.query(`${sql} RETURNING id`, values);
  return rows[0].id;
}

async function seedUser(email, name) {
  const id = await insertId('INSERT INTO users (email, password_hash, name) VALUES ($1, $2, $3)', [email, 'unused', name]);
  const category = (categoryName, isDefault) =>
    insertId('INSERT INTO categories (owner_id, name, is_default) VALUES ($1, $2, $3)', [id, categoryName, isDefault]);
  return {
    id,
    email,
    defaultCategoryId: await category('기본', true),
    workCategoryId: await category('업무', false),
  };
}

function seedSchedule(categoryId, title, startDate, endDate, startTime, endTime, recurrence = 'none') {
  return insertId(
    `INSERT INTO schedules (category_id, title, start_date, end_date, start_time, end_time, recurrence)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [categoryId, title, startDate, endDate, startTime, endTime, recurrence],
  );
}

// 시나리오 1.2의 초기 데이터. 빈 DB에 넣고 ID를 돌려준다
export async function seedScenario() {
  const minji = await seedUser('minji@example.com', '민지');
  const junho = await seedUser('junho@example.com', '준호');
  const schedules = {
    report: await seedSchedule(minji.workCategoryId, '보고서 제출', '2026-12-15', '2026-12-15', null, null),
    teamMeeting: await seedSchedule(minji.workCategoryId, '팀 회의', '2026-12-16', '2026-12-16', '09:30', '11:00'),
    weeklyExercise: await seedSchedule(minji.defaultCategoryId, '주간 운동', '2026-12-02', '2026-12-02', '19:00', '20:00', 'weekly'),
    dentist: await seedSchedule(minji.defaultCategoryId, '치과', '2026-12-18', '2026-12-18', '14:00', '15:00'),
    clientVisit: await seedSchedule(junho.workCategoryId, '고객사 방문', '2026-12-17', '2026-12-17', '10:00', '12:00'),
    hospital: await seedSchedule(junho.defaultCategoryId, '병원 진료', '2026-12-17', '2026-12-17', '15:00', '16:00'),
    businessTrip: await seedSchedule(junho.workCategoryId, '출장', '2026-12-21', '2026-12-23', null, null),
  };
  await pool.query('INSERT INTO completions (schedule_id, occurrence_no) VALUES ($1, 1), ($1, 2)', [schedules.weeklyExercise]);
  return { minji, junho, schedules };
}

export function startServer(app) {
  return new Promise((resolve, reject) => {
    const server = app.listen(0, (error) => {
      if (error) return reject(error);
      resolve({
        url: `http://localhost:${server.address().port}`,
        close: () =>
          new Promise((done) => {
            server.close(done);
            server.closeAllConnections(); // fetch가 열어 둔 keep-alive 커넥션을 기다리지 않는다
          }),
      });
    });
  });
}

// seedScenario의 사용자는 비밀번호 해시가 없어 로그인할 수 없으므로 토큰을 직접 서명한다
export function signAccessToken(userId) {
  return new SignJWT({})
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(String(userId))
    .setIssuedAt()
    .setExpirationTime('15m')
    .sign(new TextEncoder().encode(config.jwtSecret));
}

export async function callApi(serverUrl, method, path, { token, body, headers } = {}) {
  const response = await fetch(`${serverUrl}${path}`, {
    method,
    headers: {
      ...(token && { Authorization: `Bearer ${token}` }),
      ...(body !== undefined && { 'Content-Type': 'application/json' }),
      ...headers,
    },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  return { status: response.status, body: text === '' ? null : JSON.parse(text), headers: response.headers };
}

// 로그인한 사용자로 호출하는 함수. toEqual로 비교하도록 상태와 본문만 돌려준다
export async function createClient(serverUrl, userId) {
  const token = await signAccessToken(userId);
  return async (method, path, body) => {
    const response = await callApi(serverUrl, method, path, { token, body });
    return { status: response.status, body: response.body };
  };
}

const errorResponse = (status, code, message, extra) => ({ status, body: { error: { code, message, ...extra } } });
export const NO_CONTENT = { status: 204, body: null };
export const NOT_FOUND = errorResponse(404, 'NOT_FOUND', '대상을 찾을 수 없습니다.');
export const UNAUTHENTICATED = errorResponse(401, 'UNAUTHENTICATED', '로그인이 필요합니다.');
export const invalid = (fields) =>
  errorResponse(400, 'VALIDATION_FAILED', '입력한 값을 확인하세요.', fields && { fields });
export const conflict = (code, message, extra) => errorResponse(409, code, message, extra);

// 1회차부터 있는 회차의 시작일자. 무기한 반복은 limit까지만 확인한다
export async function occurrenceDates(client, scheduleId, limit = 10) {
  const dates = [];
  for (let no = 1; no <= limit; no += 1) {
    const { status, body } = await client('GET', `/api/schedules/${scheduleId}?occurrenceNo=${no}`);
    if (status === 404) break;
    dates.push(body.occurrence.startDate);
  }
  return dates;
}

// 승인된 요청과 공유 중인 공유
export async function seedShare(requesterId, ownerId, categoryIds) {
  const shareRequestId = await insertId(
    `INSERT INTO share_requests (requester_id, owner_id, message, status) VALUES ($1, $2, '이전 요청', 'approved')`,
    [requesterId, ownerId],
  );
  const shareIds = [];
  for (const categoryId of categoryIds) {
    shareIds.push(await insertId('INSERT INTO shares (share_request_id, category_id) VALUES ($1, $2)', [shareRequestId, categoryId]));
  }
  return { shareRequestId, shareIds };
}

// SC-05의 월간 결산
export async function seedMonthlySettlement(categoryId) {
  const id = await insertId(
    `INSERT INTO schedules (category_id, title, start_date, end_date, start_time, end_time, recurrence, recurrence_day, recurrence_end_date)
     VALUES ($1, '월간 결산', '2026-10-15', '2026-10-15', '14:00', '15:00', 'monthly', 15, '2027-03-15')`,
    [categoryId],
  );
  await pool.query('INSERT INTO completions (schedule_id, occurrence_no) VALUES ($1, 1), ($1, 2), ($1, 3)', [id]);
  return id;
}

// 요청이 거부된 뒤 DB가 그대로인지 비교할 때 쓴다
export async function readTables() {
  const read = async (table, order) => (await pool.query(`SELECT * FROM ${table} ORDER BY ${order}`)).rows;
  return {
    categories: await read('categories', 'id'),
    schedules: await read('schedules', 'id'),
    completions: await read('completions', 'schedule_id, occurrence_no'),
    shareRequests: await read('share_requests', 'id'),
    shares: await read('shares', 'id'),
  };
}

// console.log를 감시하는 테스트에서 업무 로그만 읽는다. 요청 로그에는 event가 없다
export const readEvents = () =>
  console.log.mock.calls.map(([line]) => JSON.parse(line)).filter((entry) => entry.event);
