import { Client } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';
import {
  conflict, createClient, invalid, NO_CONTENT, NOT_FOUND, occurrenceDates, readEvents, readTables, resetDatabase,
  seedMonthlySettlement, seedScenario, seedShare, signAccessToken, startServer,
} from './setup.js';

const TIMED = { title: '새 일정', startDate: '2026-12-18', startTime: '14:00', endDate: '2026-12-18', endTime: '15:00' };
const ALL_DAY = { title: '새 일정', startDate: '2026-12-21', endDate: '2026-12-23' };
// 11/29부터 42일. 시나리오 1.2의 모든 일정과 겹친다
const CALENDAR = '/api/schedules/calendar?startDate=2026-11-29&endDate=2027-01-09';

let now;
let server;
let users;
let ids; // 시나리오 1.2의 일정 ID
let minji;
let junho;

beforeAll(async () => {
  server = await startServer(createApp({ now: () => now }));
});
afterAll(() => server.close());

beforeEach(async () => {
  now = '2026-12-16T10:00';
  await resetDatabase();
  const { schedules, ...seeded } = await seedScenario();
  users = seeded;
  ids = schedules;
  minji = await createClient(server.url, users.minji.id);
  junho = await createClient(server.url, users.junho.id);
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

// [시작일자, 시작시간, 종료일자, 종료시간]
const period = ([startDate, startTime, endDate, endTime]) => ({ startDate, startTime, endDate, endTime });
const occurrence = (occurrenceNo, times, status) => ({ occurrenceNo, ...period(times), status });
const schedule = (id, title, category, times, rest) => ({
  id, title, category, isOwner: true, ownerName: null, ...period(times), recurrence: 'none', recurrenceEndDate: null, ...rest,
});
const defaultOf = (user) => ({ id: user.defaultCategoryId, name: '기본' });
const workOf = (user) => ({ id: user.workCategoryId, name: '업무' });
const weeklyExercise = (times, rest) =>
  schedule(ids.weeklyExercise, '주간 운동', defaultOf(users.minji), times, { recurrence: 'weekly', ...rest });

const shareJunhoWork = () => seedShare(users.minji.id, users.junho.id, [users.junho.workCategoryId]);
const titles = ({ body }) => body.schedules.map((item) => item.title);
const patch = (client, id, body) => client('PATCH', `/api/schedules/${id}`, body);
const move = (client, id, body) => client('POST', `/api/schedules/${id}/move`, body);
const resetRequired = (completionCount, changes) =>
  conflict('COMPLETION_RESET_REQUIRED', `이 변경은 이 일정의 완료 기록(${completionCount}개)을 모두 지웁니다.`, {
    details: { completionCount, changes },
  });

async function completedNos(id) {
  const { completions } = await readTables();
  return completions.filter((row) => row.schedule_id === id).map((row) => row.occurrence_no);
}

async function readBase(id) {
  const { rows } = await pool.query(
    'SELECT start_date AS "startDate", recurrence_month AS month, recurrence_day AS day FROM schedules WHERE id = $1',
    [id],
  );
  return rows[0];
}

async function representative(client, id) {
  const { body } = await client('GET', '/api/schedules');
  return body.schedules.find((item) => item.id === id).representativeOccurrence;
}

async function expectRejected(call, expected) {
  const before = await readTables();
  expect(await call()).toEqual(expected);
  expect(await readTables()).toEqual(before);
}

// 첫 회차가 2/28이고 기준일이 31일인 매월 반복. 등록으로는 만들 수 없고 이동으로만 생긴다
async function seedDay31(completed = []) {
  const { rows } = await pool.query(
    `INSERT INTO schedules (category_id, title, start_date, end_date, start_time, end_time, recurrence, recurrence_day)
     VALUES ($1, '말일 점검', '2027-02-28', '2027-02-28', '10:00', '11:00', 'monthly', 31) RETURNING id`,
    [users.minji.defaultCategoryId],
  );
  await pool.query('INSERT INTO completions SELECT $1::int, unnest($2::int[])', [rows[0].id, completed]);
  return rows[0].id;
}

describe('목록', () => {
  const ownWork = ({ minji: me, junho: other }) => `userId=${me.id}&userId=${other.id}&categoryId=${me.workCategoryId}`;
  // [조건, 쿼리, 결과]. 앞의 표는 캘린더에도 쓸 수 있는 조건이다
  const SHARED_FILTERS = [
    ['조건 없음', () => '', ['보고서 제출', '팀 회의', '주간 운동', '고객사 방문', '치과', '출장']],
    ["사용자 {나, 준호}, 카테고리 {내 '업무'}", ownWork, ['보고서 제출', '팀 회의', '고객사 방문', '출장']],
    ["카테고리 {내 '업무'}", (seeded) => `categoryId=${seeded.minji.workCategoryId}`, ['보고서 제출', '팀 회의']],
    ['사용자 {준호}', (seeded) => `userId=${seeded.junho.id}`, ['고객사 방문', '출장']],
    ["공유받지 않은 카테고리 {준호 '기본'}", (seeded) => `categoryId=${seeded.junho.defaultCategoryId}`, []],
    // 0건이면 그 카테고리의 소유자가 준호라는 것이 드러난다 (원칙 2.4)
    [
      "사용자 {준호}, 공유받지 않은 카테고리 {준호 '기본'}",
      (seeded) => `userId=${seeded.junho.id}&categoryId=${seeded.junho.defaultCategoryId}`,
      ['고객사 방문', '출장'],
    ],
    ['없는 사용자', () => 'userId=999', []],
  ];
  const LIST_FILTERS = [
    ['2단계에 상태 {시작 전}을 더함', (seeded) => `${ownWork(seeded)}&status=upcoming`, ['고객사 방문', '출장']],
    [
      '3단계에 기간 12/17~12/18을 더함',
      (seeded) => `${ownWork(seeded)}&status=upcoming&startDate=2026-12-17&endDate=2026-12-18`,
      ['고객사 방문'],
    ],
    ['내림차순', () => 'order=desc', ['출장', '치과', '고객사 방문', '주간 운동', '팀 회의', '보고서 제출']],
    ['상태 {지연, 진행 중}', () => 'status=overdue&status=in_progress', ['보고서 제출', '팀 회의']],
    ['기간 12/16~12/16', () => 'startDate=2026-12-16&endDate=2026-12-16', ['팀 회의', '주간 운동']],
    ['기간 12/9~12/9', () => 'startDate=2026-12-09&endDate=2026-12-09', ['주간 운동']],
    ['기간 12/9~12/9, 상태 {시작 전}', () => 'startDate=2026-12-09&endDate=2026-12-09&status=upcoming', []],
    ['기간의 시작일만 12/18', () => 'startDate=2026-12-18', ['치과', '출장', '주간 운동']],
    ['기간의 종료일만 12/15', () => 'endDate=2026-12-15', ['주간 운동', '보고서 제출']],
  ];

  test.each([...SHARED_FILTERS, ...LIST_FILTERS])('SC-10 %s', async (_name, getQuery, expected) => {
    await shareJunhoWork();
    const before = await readTables();
    const response = await minji('GET', `/api/schedules?${getQuery(users)}`);
    expect(response.status).toBe(200);
    expect(titles(response)).toEqual(expected);
    expect(await readTables()).toEqual(before);
  });

  test.each(SHARED_FILTERS)('FR-08 같은 조건의 캘린더가 목록과 같은 일정을 돌려준다: %s', async (_name, getQuery, expected) => {
    await shareJunhoWork();
    const response = await minji('GET', `${CALENDAR}&${getQuery(users)}`);
    expect(response.status).toBe(200);
    expect(titles(response).sort()).toEqual([...expected].sort());
  });

  test('A-08 기간을 주면 그 안에서 대표 회차를 정한다', async () => {
    const find = async (query) => {
      const { body } = await minji('GET', `/api/schedules?${query}`);
      return body.schedules.find((item) => item.id === ids.weeklyExercise).representativeOccurrence;
    };
    expect(await find('startDate=2026-12-09&endDate=2026-12-09')).toEqual(
      occurrence(2, ['2026-12-09', '19:00', '2026-12-09', '20:00'], 'completed'),
    );
    expect(await find('startDate=2026-12-18')).toEqual(
      occurrence(4, ['2026-12-23', '19:00', '2026-12-23', '20:00'], 'upcoming'),
    );
  });

  test('BR-08 반복 일정은 대표 회차와 함께 한 건만 나온다', async () => {
    const meeting = ['2026-12-16', '09:30', '2026-12-16', '11:00'];
    expect(await minji('GET', '/api/schedules?startDate=2026-12-16&endDate=2026-12-16')).toEqual({
      status: 200,
      body: {
        schedules: [
          {
            ...schedule(ids.teamMeeting, '팀 회의', workOf(users.minji), meeting),
            representativeOccurrence: occurrence(1, meeting, 'in_progress'),
          },
          {
            ...weeklyExercise(['2026-12-02', '19:00', '2026-12-02', '20:00']),
            representativeOccurrence: occurrence(3, ['2026-12-16', '19:00', '2026-12-16', '20:00'], 'upcoming'),
          },
        ],
      },
    });
  });

  test('FR-06 공유받은 일정에는 소유자 이름이 있다', async () => {
    await shareJunhoWork();
    const visit = ['2026-12-17', '10:00', '2026-12-17', '12:00'];
    const trip = ['2026-12-21', null, '2026-12-23', null];
    const shared = { isOwner: false, ownerName: '준호' };
    expect((await minji('GET', `/api/schedules?userId=${users.junho.id}`)).body.schedules).toEqual([
      {
        ...schedule(ids.clientVisit, '고객사 방문', workOf(users.junho), visit, shared),
        representativeOccurrence: occurrence(1, visit, 'upcoming'),
      },
      {
        ...schedule(ids.businessTrip, '출장', workOf(users.junho), trip, shared),
        representativeOccurrence: occurrence(1, trip, 'upcoming'),
      },
    ]);
  });

  test('BR-18 시작일시가 같으면 등록 순서이고, 내림차순은 전체를 뒤집는다', async () => {
    await minji('POST', '/api/schedules', { ...TIMED, title: '치과 예약 확인' });
    const ascending = titles(await minji('GET', '/api/schedules'));
    expect(ascending.slice(-2)).toEqual(['치과', '치과 예약 확인']);
    expect(titles(await minji('GET', '/api/schedules?order=desc'))).toEqual(ascending.reverse());
  });

  const ID_MESSAGE = 'ID는 1 이상의 정수여야 합니다.';
  test.each([
    [
      '시작일이 종료일보다 늦음',
      'startDate=2026-12-18&endDate=2026-12-17',
      { startDate: '시작일이 종료일보다 늦을 수 없습니다.' },
    ],
    [
      '없는 상태와 정렬',
      'status=done&order=up',
      { status: '진행 상태를 다시 선택하세요.', order: '정렬 방향은 asc 또는 desc여야 합니다.' },
    ],
    ['잘못된 ID', 'userId=1&userId=abc&categoryId=0', { userId: ID_MESSAGE, categoryId: ID_MESSAGE }],
  ])('D-07 조회 조건이 틀리면 400이다: %s', async (_name, query, fields) => {
    expect(await minji('GET', `/api/schedules?${query}`)).toEqual(invalid(fields));
  });
});

describe('캘린더', () => {
  test('BR-08 반복 일정은 기간 안의 회차마다, 회차별 상태로 나온다', async () => {
    const { status, body } = await minji(
      'GET',
      `/api/schedules/calendar?startDate=2026-12-01&endDate=2026-12-31&categoryId=${users.minji.defaultCategoryId}`,
    );
    const exercise = (no, day, state) => occurrence(no, [`2026-12-${day}`, '19:00', `2026-12-${day}`, '20:00'], state);
    const dentist = ['2026-12-18', '14:00', '2026-12-18', '15:00'];
    expect(status).toBe(200);
    expect(body.schedules).toEqual([
      {
        ...weeklyExercise(['2026-12-02', '19:00', '2026-12-02', '20:00']),
        occurrences: [
          exercise(1, '02', 'completed'),
          exercise(2, '09', 'completed'),
          exercise(3, '16', 'upcoming'),
          exercise(4, '23', 'upcoming'),
          exercise(5, '30', 'upcoming'),
        ],
      },
      {
        ...schedule(ids.dentist, '치과', defaultOf(users.minji), dentist),
        occurrences: [occurrence(1, dentist, 'upcoming')],
      },
    ]);
  });

  test('원칙 5.15 42일까지 조회할 수 있다', async () => {
    expect((await minji('GET', CALENDAR)).status).toBe(200);
  });

  const DATE_MESSAGE = '실제로 있는 날짜를 YYYY-MM-DD 형식으로 입력하세요.';
  test.each([
    ['기간 없음', '', { startDate: DATE_MESSAGE, endDate: DATE_MESSAGE }],
    ['종료일 없음', 'startDate=2026-12-01', { endDate: DATE_MESSAGE }],
    [
      '거꾸로인 기간',
      'startDate=2026-12-02&endDate=2026-12-01',
      { startDate: '시작일이 종료일보다 늦을 수 없습니다.' },
    ],
    ['43일', 'startDate=2026-11-29&endDate=2027-01-10', { endDate: '조회 기간은 42일을 넘을 수 없습니다.' }],
  ])('원칙 5.15 기간이 틀리면 400이다: %s', async (_name, query, fields) => {
    expect(await minji('GET', `/api/schedules/calendar?${query}`)).toEqual(invalid(fields));
  });
});

describe('1건 조회', () => {
  test('WF-07 요청한 회차를, 번호가 없으면 대표 회차를 돌려준다', async () => {
    const path = `/api/schedules/${ids.weeklyExercise}`;
    expect(await minji('GET', `${path}?occurrenceNo=4`)).toEqual({
      status: 200,
      body: {
        ...weeklyExercise(['2026-12-02', '19:00', '2026-12-02', '20:00']),
        occurrence: occurrence(4, ['2026-12-23', '19:00', '2026-12-23', '20:00'], 'upcoming'),
      },
    });
    expect((await minji('GET', path)).body.occurrence.occurrenceNo).toBe(3);
    expect((await minji('GET', `${path}?occurrenceNo=1`)).body.occurrence.status).toBe('completed');
  });

  test('FR-11 열람자에게는 소유자 이름이 있고 isOwner가 false이다', async () => {
    await shareJunhoWork();
    const times = ['2026-12-21', null, '2026-12-23', null];
    expect(await minji('GET', `/api/schedules/${ids.businessTrip}`)).toEqual({
      status: 200,
      body: {
        ...schedule(ids.businessTrip, '출장', workOf(users.junho), times, { isOwner: false, ownerName: '준호' }),
        occurrence: occurrence(1, times, 'upcoming'),
      },
    });
  });

  test('BR-07 실제로 없는 회차는 404, 형식이 틀린 회차는 400이다', async () => {
    expect(await minji('GET', `/api/schedules/${ids.dentist}?occurrenceNo=2`)).toEqual(NOT_FOUND);
    for (const value of ['0', 'abc', '2147483648']) {
      expect(await minji('GET', `/api/schedules/${ids.dentist}?occurrenceNo=${value}`), value).toEqual(
        invalid({ occurrenceNo: '회차 번호는 1 이상의 정수여야 합니다.' }),
      );
    }
  });

  test.each(['abc', '0', '01', '2147483648', '999'])('원칙 2.4 경로의 ID가 %s이면 404이다', async (id) => {
    expect(await minji('GET', `/api/schedules/${id}`)).toEqual(NOT_FOUND);
    await expectRejected(() => minji('DELETE', `/api/schedules/${id}`), NOT_FOUND);
  });

  test('원칙 3.5 해석할 수 없는 주소와 본문은 400이다', async () => {
    expect(await minji('GET', '/api/schedules/%zz')).toEqual(invalid());
    // 본문 해석이 로그인 확인보다 앞이라 토큰이 없어도 400이다
    const response = await fetch(`${server.url}/api/schedules`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"title":',
    });
    expect(response.status).toBe(400);
  });

  test.each([
    ['teamMeeting', '2026-12-16T09:29', 'upcoming'],
    ['teamMeeting', '2026-12-16T09:30', 'in_progress'],
    ['teamMeeting', '2026-12-16T10:59', 'in_progress'],
    ['teamMeeting', '2026-12-16T11:00', 'overdue'],
    ['report', '2026-12-15T23:59', 'in_progress'],
    ['report', '2026-12-16T00:00', 'overdue'],
  ])('FR-13 %s의 상태는 %s에 %s이다', async (name, time, status) => {
    now = time;
    expect((await minji('GET', `/api/schedules/${ids[name]}`)).body.occurrence.status).toBe(status);
  });
});

describe('공유 여부에 따른 조회', () => {
  const insertRequest = (status) =>
    pool.query(`INSERT INTO share_requests (requester_id, owner_id, message, status) VALUES ($1, $2, '요청', $3)`, [
      users.minji.id,
      users.junho.id,
      status,
    ]);
  const seedEndedShare = async (status) => {
    await seedShare(users.minji.id, users.junho.id, [users.junho.defaultCategoryId]);
    await pool.query('UPDATE shares SET status = $1', [status]);
  };

  test.each([
    ['요청이 없음', () => {}],
    ['대기 중', () => insertRequest('pending')],
    ['거절됨', () => insertRequest('rejected')],
    ['다른 카테고리만 승인됨', shareJunhoWork],
    ['취소됨', () => seedEndedShare('cancelled')],
    ['중단됨', () => seedEndedShare('stopped')],
    ['내가 상대에게만 공유함', () => seedShare(users.junho.id, users.minji.id, [users.minji.defaultCategoryId])],
  ])('FR-11 승인되지 않은 일정이 모든 조회의 본문에 없다: %s', async (_name, setUp) => {
    await setUp();
    const user = `&userId=${users.junho.id}`;
    const category = `&categoryId=${users.junho.defaultCategoryId}`;
    for (const path of ['/api/schedules?order=asc', CALENDAR]) {
      for (const filter of ['', user, category, user + category]) {
        const response = await minji('GET', path + filter);
        expect(response.status).toBe(200);
        expect(JSON.stringify(response.body), path + filter).not.toContain('병원 진료');
      }
    }
    expect(await minji('GET', `/api/schedules/${ids.hospital}`)).toEqual(NOT_FOUND);
  });

  test('BR-15 카테고리를 옮긴 일정은 새 카테고리의 공유 여부를 따른다', async () => {
    await shareJunhoWork();
    await patch(junho, ids.hospital, { categoryId: users.junho.workCategoryId });
    await patch(junho, ids.clientVisit, { categoryId: users.junho.defaultCategoryId });
    for (const path of ['/api/schedules?', `${CALENDAR}&`]) {
      expect(titles(await minji('GET', `${path}userId=${users.junho.id}`)).sort()).toEqual(['병원 진료', '출장']);
    }
    expect((await minji('GET', `/api/schedules/${ids.hospital}`)).status).toBe(200);
    expect(await minji('GET', `/api/schedules/${ids.clientVisit}`)).toEqual(NOT_FOUND);
  });

  test('원칙 5.17 일정 수가 늘어도 조회의 SQL 실행 횟수가 같다', async () => {
    const countQueries = async (path) => {
      const query = vi.spyOn(Client.prototype, 'query');
      const { status } = await minji('GET', path);
      const count = query.mock.calls.length;
      query.mockRestore();
      expect(status).toBe(200);
      return count;
    };
    const countBoth = async () => [await countQueries('/api/schedules'), await countQueries(CALENDAR)];
    const before = await countBoth();
    expect(Math.min(...before)).toBeGreaterThan(0);
    await pool.query(
      `INSERT INTO schedules (category_id, title, start_date, end_date, recurrence)
       SELECT $1::int, '추가 ' || n, '2026-12-01', '2026-12-01', 'daily' FROM generate_series(1, 50) n`,
      [users.minji.defaultCategoryId],
    );
    expect((await minji('GET', '/api/schedules')).body.schedules).toHaveLength(54);
    expect(await countBoth()).toEqual(before);
  });
});

describe('등록', () => {
  const create = (body) => minji('POST', '/api/schedules', body);

  test("FR-04 카테고리를 보내지 않으면 '기본'에, 보내면 그 카테고리에 등록된다", async () => {
    expect(await create(TIMED)).toEqual({
      status: 201,
      body: schedule(expect.any(Number), '새 일정', defaultOf(users.minji), ['2026-12-18', '14:00', '2026-12-18', '15:00']),
    });
    expect(await create({ ...ALL_DAY, categoryId: users.minji.workCategoryId })).toEqual({
      status: 201,
      body: schedule(expect.any(Number), '새 일정', workOf(users.minji), ['2026-12-21', null, '2026-12-23', null]),
    });
  });

  test.each([
    ['weekly', { month: null, day: null }],
    ['monthly', { month: null, day: 31 }],
    ['yearly', { month: 1, day: 31 }],
  ])('A-10 %s 반복의 기준일을 시작일자에서 정한다', async (recurrence, base) => {
    const date = '2027-01-31';
    const response = await create({ ...ALL_DAY, startDate: date, endDate: date, recurrence, recurrenceEndDate: '2028-01-31' });
    expect(response).toMatchObject({ status: 201, body: { recurrence, recurrenceEndDate: '2028-01-31' } });
    expect(await readBase(response.body.id)).toEqual({ startDate: date, ...base });
  });

  test.each([
    ['A-19 24시간 매일 반복', { ...TIMED, startDate: '2026-12-17', startTime: '22:00', endTime: '22:00', recurrence: 'daily' }],
    ['A-19 3일 일정의 매주 반복', { ...ALL_DAY, recurrence: 'weekly' }],
    ['W-04 제목 100자', { ...TIMED, title: '가'.repeat(100) }],
  ])('%s는 저장된다', async (_name, body) => {
    expect((await create(body)).status).toBe(201);
  });

  const TOO_LONG = { recurrence: '매일 반복하는 일정은 1일을 넘을 수 없습니다.' };
  test.each([
    ['W-04 제목 없음', { ...TIMED, title: undefined }, { title: '제목을 입력하세요.' }],
    ['W-04 제목 101자', { ...TIMED, title: '가'.repeat(101) }, { title: '제목은 100자 이내여야 합니다.' }],
    [
      'BR-04 시작시간만 입력',
      { ...TIMED, endTime: null },
      { endTime: '시작시간과 종료시간은 함께 입력하거나 함께 비우세요.' },
    ],
    ['BR-04 14:00~14:00', { ...TIMED, endTime: '14:00' }, { endTime: '종료일시는 시작일시보다 뒤여야 합니다.' }],
    [
      'BR-04 종료일자가 빠름',
      { ...ALL_DAY, endDate: '2026-12-20' },
      { endDate: '종료일자는 시작일자보다 빠를 수 없습니다.' },
    ],
    [
      '원칙 3.3 없는 날짜',
      { ...ALL_DAY, startDate: '2026-11-31' },
      { startDate: '실제로 있는 날짜를 YYYY-MM-DD 형식으로 입력하세요.' },
    ],
    [
      'BR-07 반복 종료일이 시작일자보다 빠름',
      { ...TIMED, recurrence: 'weekly', recurrenceEndDate: '2026-12-17' },
      { recurrenceEndDate: '반복 종료일은 시작일자보다 빠를 수 없습니다.' },
    ],
    ['A-19 3일 일정의 매일 반복', { ...ALL_DAY, recurrence: 'daily' }, TOO_LONG],
    [
      'A-19 25시간 매일 반복',
      { ...TIMED, startDate: '2026-12-17', startTime: '22:00', endTime: '23:00', recurrence: 'daily' },
      TOO_LONG,
    ],
  ])('%s: 저장하지 않고 이유를 돌려준다', async (_name, body, fields) => {
    await expectRejected(() => create(body), invalid(fields));
  });
});

describe('권한', () => {
  test.each([
    ['남의 카테고리', () => users.junho.defaultCategoryId],
    ['공유받은 카테고리', () => users.junho.workCategoryId],
    ['없는 카테고리', () => 999],
  ])('원칙 2.4 %s로 등록하거나 수정하면 404이고 DB가 그대로이다', async (_name, getId) => {
    await shareJunhoWork();
    await expectRejected(() => minji('POST', '/api/schedules', { ...TIMED, categoryId: getId() }), NOT_FOUND);
    await expectRejected(() => patch(minji, ids.report, { title: '바꾼 제목', categoryId: getId() }), NOT_FOUND);
  });

  test.each([
    ['수정', 'PATCH', '', { title: '바꾼 제목' }],
    ['초기화를 확인한 수정', 'PATCH', '', { recurrence: 'daily', resetCompletions: true }],
    ['입력이 틀린 수정', 'PATCH', '', { title: '' }],
    ['삭제', 'DELETE', ''],
    ['이동', 'POST', '/move', { occurrenceNo: 3, startDate: '2026-12-17', startTime: '19:00', resetCompletions: true }],
    ['완료', 'PUT', '/completions/3'],
    ['완료 해제', 'DELETE', '/completions/1'],
  ])('BR-05 남의 일정과 공유받은 일정의 %s은(는) 404이고 DB가 그대로이다', async (_name, method, suffix, body) => {
    const path = `/api/schedules/${ids.weeklyExercise}`;
    expect(await junho('GET', path)).toEqual(NOT_FOUND);
    await expectRejected(() => junho(method, path + suffix, body), NOT_FOUND);

    await seedShare(users.junho.id, users.minji.id, [users.minji.defaultCategoryId]);
    expect((await junho('GET', path)).status).toBe(200);
    await expectRejected(() => junho(method, path + suffix, body), NOT_FOUND);
  });
});

describe('수정', () => {
  const NEW_START = { startDate: '2026-12-03', endDate: '2026-12-03' };

  test('SC-04 시간만 바꾸면 확인 없이 저장되고 완료 기록이 유지된다', async () => {
    expect(await patch(minji, ids.weeklyExercise, { startTime: '18:00', endTime: '19:00' })).toEqual({
      status: 200,
      body: weeklyExercise(['2026-12-02', '18:00', '2026-12-02', '19:00']),
    });
    expect(await completedNos(ids.weeklyExercise)).toEqual([1, 2]);
  });

  test('SC-04 시작일자를 바꾸면 409이고 그대로이며, 확인하면 4회차가 되고 기록이 사라진다', async () => {
    await patch(minji, ids.weeklyExercise, { startTime: '18:00', endTime: '19:00' });
    await patch(minji, ids.weeklyExercise, { recurrenceEndDate: '2026-12-30' });
    expect(await occurrenceDates(minji, ids.weeklyExercise)).toEqual([
      '2026-12-02', '2026-12-09', '2026-12-16', '2026-12-23', '2026-12-30',
    ]);
    expect(await completedNos(ids.weeklyExercise)).toEqual([1, 2]);

    const required = resetRequired(2, { startDate: { before: '2026-12-02', after: '2026-12-03' } });
    await expectRejected(() => patch(minji, ids.weeklyExercise, NEW_START), required);
    await expectRejected(() => patch(minji, ids.weeklyExercise, { ...NEW_START, resetCompletions: false }), required);

    expect(await patch(minji, ids.weeklyExercise, { ...NEW_START, resetCompletions: true })).toEqual({
      status: 200,
      body: weeklyExercise(['2026-12-03', '18:00', '2026-12-03', '19:00'], { recurrenceEndDate: '2026-12-30' }),
    });
    expect(await occurrenceDates(minji, ids.weeklyExercise)).toEqual([
      '2026-12-03', '2026-12-10', '2026-12-17', '2026-12-24',
    ]);
    expect(await completedNos(ids.weeklyExercise)).toEqual([]);
    expect(await representative(minji, ids.weeklyExercise)).toMatchObject({
      occurrenceNo: 1, startDate: '2026-12-03', status: 'overdue',
    });
  });

  test.each([
    ['daily', {}],
    ['none', {}],
    ['monthly', { recurrenceDay: { before: null, after: 2 } }],
    ['yearly', { recurrenceMonth: { before: null, after: 12 }, recurrenceDay: { before: null, after: 2 } }],
  ])('BR-21 반복 유형만 %s로 바꾼 409에 변경 전후 값과 기록 수가 있다', async (recurrence, baseChanges) => {
    const changes = { recurrence: { before: 'weekly', after: recurrence }, ...baseChanges };
    await expectRejected(() => patch(minji, ids.weeklyExercise, { recurrence }), resetRequired(2, changes));
    const confirmed = await patch(minji, ids.weeklyExercise, { recurrence, resetCompletions: true });
    expect(confirmed).toMatchObject({ status: 200, body: { recurrence } });
    expect(await completedNos(ids.weeklyExercise)).toEqual([]);
  });

  test('BR-21 일반 일정을 반복으로 바꿔도 확인을 받는다', async () => {
    await minji('PUT', `/api/schedules/${ids.dentist}/completions/1`);
    await expectRejected(
      () => patch(minji, ids.dentist, { recurrence: 'weekly' }),
      resetRequired(1, { recurrence: { before: 'none', after: 'weekly' } }),
    );
  });

  test("A-09 반복 종료일이 있으면 '없음'으로 바꿀 때 종료일도 비워야 한다", async () => {
    await patch(minji, ids.weeklyExercise, { recurrenceEndDate: '2026-12-30' });
    await expectRejected(
      () => patch(minji, ids.weeklyExercise, { recurrence: 'none' }),
      invalid({ recurrenceEndDate: '반복하지 않는 일정에는 반복 종료일을 넣을 수 없습니다.' }),
    );
    await expectRejected(
      () => patch(minji, ids.weeklyExercise, { recurrence: 'none', recurrenceEndDate: null }),
      resetRequired(2, { recurrence: { before: 'weekly', after: 'none' } }),
    );
  });

  test('BR-21 반복 종료일을 앞당기면 사라진 회차의 기록만 지운다', async () => {
    expect((await patch(minji, ids.weeklyExercise, { recurrenceEndDate: '2026-12-08' })).status).toBe(200);
    expect(await completedNos(ids.weeklyExercise)).toEqual([1]);
    expect(await representative(minji, ids.weeklyExercise)).toMatchObject({ occurrenceNo: 1, status: 'completed' });
  });

  test('BR-21 완료 기록이 없으면 시작일자 변경이 확인 없이 저장된다', async () => {
    await pool.query('DELETE FROM completions');
    expect(await patch(minji, ids.weeklyExercise, NEW_START)).toMatchObject({ status: 200, body: NEW_START });
  });

  test('BR-21 초기화가 필요 없으면 확인 값을 보내도 기록을 지우지 않는다', async () => {
    const body = { startTime: '18:00', endTime: '19:00', resetCompletions: true };
    expect((await patch(minji, ids.weeklyExercise, body)).status).toBe(200);
    expect(await completedNos(ids.weeklyExercise)).toEqual([1, 2]);
  });

  test('BR-21 일반 일정은 날짜를 바꿔도 완료 기록이 유지된다', async () => {
    await minji('PUT', `/api/schedules/${ids.report}/completions/1`);
    expect((await patch(minji, ids.report, { startDate: '2026-12-16', endDate: '2026-12-16' })).status).toBe(200);
    expect(await completedNos(ids.report)).toEqual([1]);
  });

  test.each([
    ['제목만 보냄', { title: '바꾼 제목' }],
    ['같은 시작일자와 반복 유형도 보냄', { title: '바꾼 제목', startDate: '2027-02-28', recurrence: 'monthly' }],
  ])("원칙 2.5 제목만 고치면 첫 회차의 '일'과 다른 기준일이 유지된다: %s", async (_name, body) => {
    const id = await seedDay31([1]);
    expect(await patch(minji, id, body)).toMatchObject({ status: 200, body: { title: '바꾼 제목' } });
    expect(await readBase(id)).toEqual({ startDate: '2027-02-28', month: null, day: 31 });
    expect(await completedNos(id)).toEqual([1]);
  });

  test('A-11 시작일자를 바꾸면 그 날짜가 새 기준일이 된다', async () => {
    const id = await seedDay31();
    expect((await patch(minji, id, { startDate: '2027-03-05', endDate: '2027-03-05' })).status).toBe(200);
    expect(await readBase(id)).toEqual({ startDate: '2027-03-05', month: null, day: 5 });
  });

  test.each([
    [
      '합친 결과의 종료가 시작보다 빠름',
      'teamMeeting',
      { startDate: '2026-12-17', endDate: '2026-12-17', endTime: '09:00' },
      { endTime: '종료일시는 시작일시보다 뒤여야 합니다.' },
    ],
    [
      '시작시간만 비움',
      'teamMeeting',
      { startTime: null },
      { startTime: '시작시간과 종료시간은 함께 입력하거나 함께 비우세요.' },
    ],
    ['카테고리를 비움', 'teamMeeting', { categoryId: null }, { categoryId: '카테고리를 다시 선택하세요.' }],
    [
      '확인 값이 문자열임',
      'weeklyExercise',
      { ...NEW_START, resetCompletions: 'true' },
      { resetCompletions: 'true 또는 false여야 합니다.' },
    ],
  ])('FR-05 저장하지 않고 이유를 돌려준다: %s', async (_name, name, body, fields) => {
    await expectRejected(() => patch(minji, ids[name], body), invalid(fields));
  });

  test('SC-04 시작일자가 반복 종료일보다 늦으면 저장되지 않는다', async () => {
    await patch(minji, ids.weeklyExercise, { recurrenceEndDate: '2026-12-30' });
    await expectRejected(
      () => patch(minji, ids.weeklyExercise, { startDate: '2026-12-31', endDate: '2026-12-31', resetCompletions: true }),
      invalid({ recurrenceEndDate: '반복 종료일은 시작일자보다 빠를 수 없습니다.' }),
    );
  });
});

describe('삭제', () => {
  test('BR-10 일정과 완료 기록이 모두 사라지고 다른 일정은 그대로이다', async () => {
    const before = await readTables();
    expect(await minji('DELETE', `/api/schedules/${ids.weeklyExercise}`)).toEqual(NO_CONTENT);
    expect(await readTables()).toEqual({
      ...before,
      schedules: before.schedules.filter((row) => row.id !== ids.weeklyExercise),
      completions: [],
    });
    expect(await minji('GET', `/api/schedules/${ids.weeklyExercise}`)).toEqual(NOT_FOUND);
  });
});

describe('이동', () => {
  test('BR-06 일반 일정은 길이를 유지하며 놓은 위치로 옮겨진다 (SC-05)', async () => {
    const visit = (times) => ({ status: 200, body: schedule(ids.clientVisit, '고객사 방문', workOf(users.junho), times) });
    expect(await move(junho, ids.clientVisit, { occurrenceNo: 1, startDate: '2026-12-18', startTime: '13:00' })).toEqual(
      visit(['2026-12-18', '13:00', '2026-12-18', '15:00']),
    );
    expect(await move(junho, ids.clientVisit, { occurrenceNo: 1, startDate: '2026-12-22', startTime: '13:00' })).toEqual(
      visit(['2026-12-22', '13:00', '2026-12-22', '15:00']),
    );
    expect(await move(junho, ids.businessTrip, { occurrenceNo: 1, startDate: '2026-12-28', startTime: null })).toEqual({
      status: 200,
      body: schedule(ids.businessTrip, '출장', workOf(users.junho), ['2026-12-28', null, '2026-12-30', null]),
    });
  });

  test('SC-05 월간 결산은 확인 전에는 409이고, 확인하면 회차 수를 유지하며 옮겨진다', async () => {
    const id = await seedMonthlySettlement(users.junho.workCategoryId);
    const target = { occurrenceNo: 4, startDate: '2027-01-20', startTime: '14:00' };
    await expectRejected(
      () => move(junho, id, target),
      resetRequired(3, {
        startDate: { before: '2026-10-15', after: '2026-10-20' },
        recurrenceDay: { before: 15, after: 20 },
      }),
    );
    expect(await move(junho, id, { ...target, resetCompletions: true })).toEqual({
      status: 200,
      body: schedule(id, '월간 결산', workOf(users.junho), ['2026-10-20', '14:00', '2026-10-20', '15:00'], {
        recurrence: 'monthly',
        recurrenceEndDate: '2027-03-20',
      }),
    });
    expect(await occurrenceDates(junho, id)).toEqual([
      '2026-10-20', '2026-11-20', '2026-12-20', '2027-01-20', '2027-02-20', '2027-03-20',
    ]);
    expect(await completedNos(id)).toEqual([]);
    expect(await representative(junho, id)).toMatchObject({ occurrenceNo: 1, startDate: '2026-10-20', status: 'overdue' });
  });

  test('BR-21 같은 날 시간만 옮기면 확인 없이 저장되고 완료 기록이 유지된다', async () => {
    const id = await seedMonthlySettlement(users.junho.workCategoryId);
    expect(await move(junho, id, { occurrenceNo: 4, startDate: '2027-01-15', startTime: '16:00' })).toMatchObject({
      status: 200,
      body: { startDate: '2026-10-15', startTime: '16:00', endTime: '17:00', recurrenceEndDate: '2027-03-15' },
    });
    expect(await completedNos(id)).toEqual([1, 2, 3]);
  });

  test('BR-10 2/28 회차의 시간만 옮기면 기준일 31일이 유지된다', async () => {
    const id = await seedDay31([1]);
    expect((await move(minji, id, { occurrenceNo: 1, startDate: '2027-02-28', startTime: '15:00' })).status).toBe(200);
    expect(await readBase(id)).toEqual({ startDate: '2027-02-28', month: null, day: 31 });
    expect((await minji('GET', `/api/schedules/${id}?occurrenceNo=2`)).body.occurrence).toEqual(
      occurrence(2, ['2027-03-31', '15:00', '2027-03-31', '16:00'], 'upcoming'),
    );
    expect(await completedNos(id)).toEqual([1]);
  });

  test('BR-21 기준일만 바뀌는 이동도 409이고 details에 변경 전후의 기준일이 있다', async () => {
    const id = await seedDay31([1]);
    const target = { occurrenceNo: 2, startDate: '2027-03-28', startTime: '10:00' };
    await expectRejected(() => move(minji, id, target), resetRequired(1, { recurrenceDay: { before: 31, after: 28 } }));
    expect((await move(minji, id, { ...target, resetCompletions: true })).status).toBe(200);
    expect(await readBase(id)).toEqual({ startDate: '2027-02-28', month: null, day: 28 });
    expect(await completedNos(id)).toEqual([]);
  });

  test('FR-17 2027-01-15 매월 반복의 3/15 회차를 2/28로 옮기면 이후 28일에 나타난다', async () => {
    const { body } = await minji('POST', '/api/schedules', {
      ...TIMED, startDate: '2027-01-15', endDate: '2027-01-15', recurrence: 'monthly',
    });
    expect((await move(minji, body.id, { occurrenceNo: 3, startDate: '2027-02-28', startTime: '14:00' })).status).toBe(200);
    expect(await occurrenceDates(minji, body.id, 4)).toEqual(['2026-12-28', '2027-01-28', '2027-02-28', '2027-03-28']);
  });

  test('BR-10 매주 반복을 하루 옮기면 모든 회차가 하루씩 이동한다', async () => {
    const target = { occurrenceNo: 3, startDate: '2026-12-17', startTime: '19:00' };
    await expectRejected(
      () => move(minji, ids.weeklyExercise, target),
      resetRequired(2, { startDate: { before: '2026-12-02', after: '2026-12-03' } }),
    );
    expect((await move(minji, ids.weeklyExercise, { ...target, resetCompletions: true })).status).toBe(200);
    expect(await occurrenceDates(minji, ids.weeklyExercise, 3)).toEqual(['2026-12-03', '2026-12-10', '2026-12-17']);
    expect(await completedNos(ids.weeklyExercise)).toEqual([]);
  });

  test.each([
    [
      'P-09 종일 일정에 시간을 넣음',
      'report',
      { occurrenceNo: 1, startDate: '2026-12-17', startTime: '10:00' },
      { startTime: '종일 일정은 시간이 있는 일정으로 옮길 수 없습니다.' },
    ],
    [
      'P-09 시간 일정에서 시간을 뺌',
      'dentist',
      { occurrenceNo: 1, startDate: '2026-12-17', startTime: null },
      { startTime: '시간이 있는 일정은 종일 일정으로 옮길 수 없습니다.' },
    ],
    [
      '원칙 1.3 빈 본문',
      'dentist',
      {},
      {
        occurrenceNo: '회차 번호는 1 이상의 정수여야 합니다.',
        startDate: '실제로 있는 날짜를 YYYY-MM-DD 형식으로 입력하세요.',
        startTime: '시각을 HH:mm 형식으로 입력하세요.',
      },
    ],
    [
      'BR-10 첫 회차가 날짜 범위를 벗어남',
      'weeklyExercise',
      { occurrenceNo: 3, startDate: '0001-01-01', startTime: '19:00', resetCompletions: true },
      { startDate: '옮긴 일정이 입력할 수 있는 날짜 범위를 벗어납니다.' },
    ],
  ])('%s: 400이고 DB가 그대로이다', async (_name, name, body, fields) => {
    await expectRejected(() => move(minji, ids[name], body), invalid(fields));
  });

  test('BR-07 없는 회차 번호로 옮기면 404이고 DB가 그대로이다', async () => {
    const id = await seedMonthlySettlement(users.minji.workCategoryId);
    const target = { startDate: '2027-04-20', startTime: '14:00', resetCompletions: true };
    await expectRejected(() => move(minji, id, { ...target, occurrenceNo: 7 }), NOT_FOUND);
    await expectRejected(() => move(minji, ids.dentist, { ...target, occurrenceNo: 2 }), NOT_FOUND);
  });
});

describe('완료', () => {
  const completion = (method, id, no) => minji(method, `/api/schedules/${id}/completions/${no}`);

  test('BR-21 지정한 회차만 완료되고 해제되며, 두 번 해도 결과가 같다', async () => {
    for (let count = 0; count < 2; count += 1) {
      expect(await completion('PUT', ids.weeklyExercise, 5)).toEqual(NO_CONTENT);
      expect(await completedNos(ids.weeklyExercise)).toEqual([1, 2, 5]);
    }
    for (let count = 0; count < 2; count += 1) {
      expect(await completion('DELETE', ids.weeklyExercise, 1)).toEqual(NO_CONTENT);
      expect(await completedNos(ids.weeklyExercise)).toEqual([2, 5]);
    }
    const { body } = await minji('GET', CALENDAR);
    const { occurrences } = body.schedules.find((item) => item.id === ids.weeklyExercise);
    expect(occurrences.map((item) => item.status)).toEqual([
      'overdue', 'completed', 'upcoming', 'upcoming', 'completed', 'upcoming',
    ]);
  });

  test.each([
    ['일반 일정의 2회차', 'dentist', 2],
    ['반복 종료일 뒤의 회차', 'weeklyExercise', 6],
    ['0회차', 'dentist', 0],
    ['숫자가 아닌 회차', 'dentist', 'abc'],
    ['너무 큰 회차', 'dentist', 2147483648],
  ])('BR-07 %s는 404이고 기록이 그대로이다', async (_name, name, no) => {
    await patch(minji, ids.weeklyExercise, { recurrenceEndDate: '2026-12-30' });
    await expectRejected(() => completion('PUT', ids[name], no), NOT_FOUND);
    await expectRejected(() => completion('DELETE', ids[name], no), NOT_FOUND);
  });
});

describe('변경의 잠금과 원자성', () => {
  test('원칙 2.5 일정을 바꾸는 도중의 완료 표시는 변경이 끝난 일정으로 판정한다', async () => {
    const other = new Client({ connectionString: process.env.DATABASE_URL });
    await other.connect();
    try {
      await other.query('BEGIN');
      await other.query('SELECT 1 FROM schedules WHERE id = $1 FOR UPDATE', [ids.weeklyExercise]);
      await other.query(`UPDATE schedules SET recurrence = 'none' WHERE id = $1`, [ids.weeklyExercise]);
      await other.query('DELETE FROM completions WHERE schedule_id = $1', [ids.weeklyExercise]);

      let settled = false;
      const completing = minji('PUT', `/api/schedules/${ids.weeklyExercise}/completions/3`).finally(() => { settled = true; });
      // 잠금을 기다리거나, 잠금이 없어 먼저 끝날 때까지
      await vi.waitFor(async () => {
        const { rows } = await pool.query(
          `SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`,
        );
        expect(settled || rows.length > 0).toBe(true);
      }, 5000);
      await other.query('COMMIT');

      expect(await completing).toEqual(NOT_FOUND);
      expect(await completedNos(ids.weeklyExercise)).toEqual([]);
    } finally {
      await other.end();
    }
  });

  test('원칙 1.5 일정 변경을 커밋하지 못하면 완료 기록도 지워지지 않는다', async () => {
    const before = await readTables();
    // 완료 기록까지 지운 뒤 커밋할 때 실패하게 한다
    await pool.query(`
      CREATE FUNCTION test_reject_commit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION '커밋 거부'; END $$;
      CREATE CONSTRAINT TRIGGER test_reject_commit AFTER UPDATE ON schedules
        DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION test_reject_commit()`);
    try {
      const response = await patch(minji, ids.weeklyExercise, {
        startDate: '2026-12-03', endDate: '2026-12-03', resetCompletions: true,
      });
      expect(response.status).toBe(500);
    } finally {
      await pool.query('DROP FUNCTION test_reject_commit CASCADE');
    }
    expect(await readTables()).toEqual(before);
  });
});

describe('업무 로그', () => {
  test('원칙 5.16 변경마다 이벤트와 주요 데이터를 남기고 제목과 토큰은 남기지 않는다', async () => {
    const userId = users.minji.id;
    const { body } = await minji('POST', '/api/schedules', { ...TIMED, title: 'title-marker', recurrence: 'monthly' });
    const path = `/api/schedules/${body.id}`;
    await minji('PUT', `${path}/completions/1`);
    await minji('DELETE', `${path}/completions/1`);
    await minji('PUT', `${path}/completions/2`);
    await patch(minji, body.id, { title: 'title-marker 2', recurrenceEndDate: '2026-12-31' });
    await move(minji, body.id, { occurrenceNo: 1, startDate: '2026-12-21', startTime: '16:00' });
    await minji('DELETE', path);

    const created = {
      categoryId: users.minji.defaultCategoryId,
      startDate: '2026-12-18',
      startTime: '14:00',
      endDate: '2026-12-18',
      endTime: '15:00',
      recurrence: 'monthly',
      recurrenceMonth: null,
      recurrenceDay: 18,
      recurrenceEndDate: null,
    };
    const updated = { ...created, recurrenceEndDate: '2026-12-31' };
    const moved = {
      ...created,
      startDate: '2026-12-21',
      startTime: '16:00',
      endDate: '2026-12-21',
      endTime: '17:00',
      recurrenceDay: 21,
      recurrenceEndDate: '2026-12-21',
    };
    const base = { userId, scheduleId: body.id };
    expect(readEvents()).toEqual([
      { event: 'schedule_created', ...base, after: created },
      { event: 'occurrence_completed', ...base, occurrenceNo: 1 },
      { event: 'occurrence_uncompleted', ...base, occurrenceNo: 1 },
      { event: 'occurrence_completed', ...base, occurrenceNo: 2 },
      { event: 'schedule_updated', ...base, before: created, after: updated, removedCompletionCount: 1 },
      { event: 'schedule_moved', ...base, occurrenceNo: 1, before: updated, after: moved, removedCompletionCount: 0 },
      { event: 'schedule_deleted', ...base },
    ]);
    const logs = JSON.stringify([console.log.mock.calls, console.error.mock.calls]);
    const [tokenHeader] = (await signAccessToken(userId)).split('.');
    for (const secret of ['title-marker', '기본', '민지', 'example.com', tokenHeader]) expect(logs).not.toContain(secret);
  });

  test('원칙 5.16 거부한 변경은 성공 로그를 남기지 않는다', async () => {
    await patch(minji, ids.weeklyExercise, { recurrence: 'daily' });
    await patch(minji, ids.clientVisit, { title: '바꾼 제목' });
    await minji('POST', '/api/schedules', { ...TIMED, title: '' });
    await minji('PUT', `/api/schedules/${ids.dentist}/completions/2`);
    expect(readEvents()).toEqual([
      {
        event: 'completion_reset_required',
        userId: users.minji.id,
        scheduleId: ids.weeklyExercise,
        completionCount: 2,
        changes: { recurrence: { before: 'weekly', after: 'daily' } },
      },
    ]);
  });

  test('원칙 5.16 조회는 기간과 개수를 남긴다', async () => {
    const range = { startDate: '2026-12-01', endDate: '2026-12-31' };
    await minji('GET', '/api/schedules');
    await minji('GET', `/api/schedules/calendar?${new URLSearchParams(range)}`);
    const base = { userId: users.minji.id, scheduleCount: 4 };
    expect(readEvents()).toEqual([
      { event: 'schedules_listed', ...base, startDate: null, endDate: null },
      { event: 'calendar_listed', ...base, ...range, occurrenceCount: 8 },
    ]);
  });
});
