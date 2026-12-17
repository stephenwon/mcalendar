// 사용자 시나리오 SC-01~11의 종합 테스트. 실행: npm run test:scenario
// 단계마다 결과를 남기고 test/scenario-report.md를 새로 쓴다. 데이터도 HTTP로만 만들고, DB는 비우기만 한다
// setup.js가 접속 주소를 테스트 DB로 바꾸므로 가장 먼저 import한다
import { callApi, resetDatabase, startServer } from './setup.js';
import { deepStrictEqual as equal, partialDeepStrictEqual as matches } from 'node:assert';
import { readFileSync, writeFileSync } from 'node:fs';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';

const REPORT = new URL('scenario-report.md', import.meta.url);
const BASE_TIME = '2026-12-16T10:00';
const PASSWORD = '12345678';
const S = '/api/schedules';
const REASON = '고객사 일정을 계속 보고 싶습니다.';

let now = BASE_TIME;
const server = await startServer(createApp({ now: () => now }));
const calls = [];
const scenarios = [];

// ---------- 실행과 기록 ----------

async function scenario(id, title, run) {
  const steps = [];
  scenarios.push({ id, title, steps });
  console.info(`\n${id} ${title}`);
  // 실패해도 다음 단계를 계속해 한 번에 모두 본다
  const step = async (name, check) => {
    let error = null;
    try {
      await check();
    } catch (e) {
      error = e;
    }
    steps.push({ name, result: error ? 'fail' : 'pass', detail: error?.message });
    console.info(`  ${error ? '✗' : '✓'} ${name}${error ? `\n${error.message.replace(/^/gm, '      ')}` : ''}`);
  };
  const uiOnly = (name) => {
    steps.push({ name, result: 'ui' });
    console.info(`  - ${name} (화면에서 확인)`);
  };
  try {
    await run(step, uiOnly);
  } catch (error) {
    await step('사전 조건 준비', () => { throw error; });
  }
}

async function api(method, path, options) {
  const response = await callApi(server.url, method, path, options);
  calls.push({ method, path: path.split('?')[0], status: response.status });
  return response;
}

// ---------- 확인 ----------

function must(response, status) {
  equal(response.status, status, `${status}이어야 하는데 ${response.status}: ${JSON.stringify(response.body)}`);
  return response.body;
}

function denied(response, status, code, field) {
  must(response, status);
  equal(response.body.error.code, code);
  if (field) equal(typeof response.body.error.fields?.[field], 'string', `${field} 칸의 이유가 없다: ${JSON.stringify(response.body)}`);
}
const invalid = (response, field) => denied(response, 400, 'VALIDATION_FAILED', field);
const notFound = (response) => denied(response, 404, 'NOT_FOUND');
function needsReset(response, completionCount) {
  denied(response, 409, 'COMPLETION_RESET_REQUIRED');
  equal(response.body.error.details.completionCount, completionCount);
}

// ---------- 사용자와 데이터 ----------

const signup = (email, name, password = PASSWORD) => api('POST', '/api/auth/signup', { body: { email, password, name } });
const login = (email, password = PASSWORD) => api('POST', '/api/auth/login', { body: { email, password } });
const timed = (date, startTime, endTime, endDate = date) => ({ startDate: date, startTime, endDate, endTime });
const allDay = (startDate, endDate = startDate) => ({ startDate, startTime: null, endDate, endTime: null });

async function signIn(email, name) {
  const { id } = must(await signup(email, name), 201);
  const { accessToken: token } = must(await login(email), 200);
  const send = (method, path, body) => api(method, path, { token, body });
  const list = async (query = '') => must(await send('GET', `${S}?${query}`), 200).schedules;
  const calendar = async (from, to, query = '') =>
    must(await send('GET', `${S}/calendar?startDate=${from}&endDate=${to}&${query}`), 200).schedules;
  return {
    id,
    token,
    send,
    list,
    calendar,
    titles: async (query) => (await list(query)).map((item) => item.title),
    // 목록의 대표 회차
    current: async (title, query) => (await list(query)).find((item) => item.title === title)?.representativeOccurrence,
    december: () => calendar('2026-12-01', '2026-12-31'),
    create: async (title, values) => must(await send('POST', S, { title, ...values }), 201),
    patch: (scheduleId, body) => send('PATCH', `${S}/${scheduleId}`, body),
    move: (scheduleId, occurrenceNo, startDate, startTime, extra) =>
      send('POST', `${S}/${scheduleId}/move`, { occurrenceNo, startDate, startTime, ...extra }),
    complete: async (scheduleId, ...numbers) => {
      for (const no of numbers) must(await send('PUT', `${S}/${scheduleId}/completions/${no}`), 204);
    },
    get: async (scheduleId) => must(await send('GET', `${S}/${scheduleId}`), 200),
    remove: (scheduleId) => send('DELETE', `${S}/${scheduleId}`),
    categories: async () => must(await send('GET', '/api/categories'), 200),
    requests: async (direction) => must(await send('GET', `/api/share-requests?direction=${direction}`), 200).shareRequests,
    shares: async () => must(await send('GET', '/api/shares'), 200),
    ask: (ownerEmail, message = REASON) => send('POST', '/api/share-requests', { ownerEmail, message }),
    approve: (requestId, categoryIds) => send('POST', `/api/share-requests/${requestId}/approve`, { categoryIds }),
    reject: (requestId) => send('POST', `/api/share-requests/${requestId}/reject`),
  };
}

// 시나리오 1.2의 초기 데이터
async function start() {
  now = BASE_TIME;
  await resetDatabase();
  const people = {};
  for (const [key, name] of [['minji', '민지'], ['junho', '준호']]) {
    const user = await signIn(`${key}@example.com`, name);
    user.work = must(await user.send('POST', '/api/categories', { name: '업무' }), 201).id;
    user.basic = (await user.categories()).myCategories.find((category) => category.isDefault).id;
    people[key] = user;
  }
  const { minji, junho } = people;
  const add = async (user, title, values) => (await user.create(title, values)).id;
  const ids = {
    report: await add(minji, '보고서 제출', { ...allDay('2026-12-15'), categoryId: minji.work }),
    meeting: await add(minji, '팀 회의', { ...timed('2026-12-16', '09:30', '11:00'), categoryId: minji.work }),
    exercise: await add(minji, '주간 운동', { ...timed('2026-12-02', '19:00', '20:00'), recurrence: 'weekly' }),
    dentist: await add(minji, '치과', timed('2026-12-18', '14:00', '15:00')),
    visit: await add(junho, '고객사 방문', { ...timed('2026-12-17', '10:00', '12:00'), categoryId: junho.work }),
    hospital: await add(junho, '병원 진료', timed('2026-12-17', '15:00', '16:00')),
    trip: await add(junho, '출장', { ...allDay('2026-12-21', '2026-12-23'), categoryId: junho.work }),
  };
  await minji.complete(ids.exercise, 1, 2);
  return { minji, junho, ids };
}

async function share(viewer, owner, categoryIds) {
  const request = must(await viewer.ask('junho@example.com'), 201);
  must(await owner.approve(request.id, categoryIds), 204);
}

// 일정의 회차를 번호 순서로 읽는다. 무기한 반복은 limit까지만 읽는다
async function occurrences(user, scheduleId, limit = 10) {
  const found = [];
  for (let no = 1; no <= limit; no += 1) {
    const response = await user.send('GET', `${S}/${scheduleId}?occurrenceNo=${no}`);
    if (response.status === 404) break;
    found.push(must(response, 200).occurrence);
  }
  return found;
}
const dates = async (...args) => (await occurrences(...args)).map((item) => item.startDate);
const states = async (...args) => (await occurrences(...args)).map((item) => item.status);
const find = (schedules, title) => schedules.find((item) => item.title === title);
const starts = (schedules, title) => find(schedules, title)?.occurrences.map((item) => item.startDate) ?? [];
const names = (schedules) => schedules.map((item) => item.title).sort();
const sorted = (...titles) => titles.sort();

// 거부된 요청이 아무것도 바꾸지 않았는지 확인한다
async function unchanged(user, scheduleId, action) {
  const read = async () => [await user.get(scheduleId), await occurrences(user, scheduleId)];
  const before = await read();
  await action();
  equal(await read(), before);
}

// ---------- 시나리오 ----------

async function sc01(step, uiOnly) {
  now = BASE_TIME;
  await resetDatabase();
  const junho = await signIn('junho@example.com', '준호');
  must(await junho.send('POST', '/api/categories', { name: '업무' }), 201);

  await step('예외 1: 형식이 틀린 이메일, 7자 비밀번호, 21자 이름은 가입되지 않는다', async () => {
    invalid(await signup('abc', '민지'), 'email');
    invalid(await signup('minji@example.com', '민지', '1234567'), 'password');
    invalid(await signup('minji@example.com', '가'.repeat(21)), 'name');
    denied(await login('minji@example.com'), 401, 'INVALID_CREDENTIALS');
  });
  let minji;
  await step("1~2. 8자 비밀번호로 가입하고 따로 로그인하면 '기본' 카테고리 1개가 있다", async () => {
    minji = await signIn('minji@example.com', '민지');
    equal((await minji.categories()).myCategories.map((item) => [item.name, item.isDefault]), [['기본', true]]);
    matches(must(await minji.send('GET', '/api/auth/me'), 200), { email: 'minji@example.com', name: '민지' });
  });
  await step('예외 1: 이미 가입된 이메일은 대소문자가 달라도 가입되지 않는다', async () => {
    denied(await signup('MINJI@example.com', '민지'), 409, 'EMAIL_ALREADY_REGISTERED', 'email');
  });
  await step('예외 2: Minji@Example.com으로도 로그인된다', async () => {
    must(await login('Minji@Example.com'), 200);
  });
  await step('예외 2: 틀린 비밀번호와 가입되지 않은 이메일의 응답이 같다', async () => {
    const wrong = await login('minji@example.com', 'wrong-password');
    const unknown = await login('nobody@example.com');
    denied(wrong, 401, 'INVALID_CREDENTIALS');
    equal([unknown.status, unknown.body], [wrong.status, wrong.body]);
  });
  let work;
  await step("3. 준호에게 같은 이름이 있어도 '업무' 카테고리를 추가할 수 있다", async () => {
    work = must(await minji.send('POST', '/api/categories', { name: '업무' }), 201).id;
    equal((await minji.categories()).myCategories.map((item) => item.name), ['기본', '업무']);
  });
  uiOnly('3. 추가한 카테고리를 일정 등록 화면에서 바로 선택할 수 있다');
  await step("예외 3: '업무'와 ' 업무 '를 다시 추가하면 거부된다", async () => {
    for (const name of ['업무', ' 업무 ']) {
      denied(await minji.send('POST', '/api/categories', { name }), 409, 'CATEGORY_NAME_DUPLICATED', 'name');
    }
  });
  await step('예외 4: 제목 없음, 시작시간만 입력, 14:00~14:00는 이유와 함께 거부된다', async () => {
    const dentist = timed('2026-12-18', '14:00', '15:00');
    invalid(await minji.send('POST', S, dentist), 'title');
    invalid(await minji.send('POST', S, { title: '치과', ...dentist, endTime: null }), 'endTime');
    invalid(await minji.send('POST', S, { title: '치과', ...dentist, endTime: '14:00' }), 'endTime');
    equal(await minji.titles(), []);
  });
  await step("4. 카테고리 없이 저장한 치과는 '기본'에 등록되고 '시작 전'이다", async () => {
    matches(await minji.create('치과', timed('2026-12-18', '14:00', '15:00')), { category: { name: '기본' } });
    equal((await minji.current('치과')).status, 'upcoming');
  });
  let meeting;
  await step("5. 팀 회의는 '업무'에 등록되고 '진행 중'이다", async () => {
    meeting = await minji.create('팀 회의', { ...timed('2026-12-16', '09:30', '11:00'), categoryId: work });
    equal(meeting.category.name, '업무');
    equal((await minji.current('팀 회의')).status, 'in_progress');
  });
  await step('6. 목록은 팀 회의, 치과 순서의 2건이다', async () => {
    equal(await minji.titles(), ['팀 회의', '치과']);
  });
  await step("7. 종료 시각 전에도 팀 회의를 '완료'로 표시할 수 있다", async () => {
    await minji.complete(meeting.id, 1);
    equal((await minji.current('팀 회의')).status, 'completed');
    equal((await minji.current('치과')).status, 'upcoming');
  });
  await step('8. 로그아웃하면 토큰을 다시 받을 수 없고, 토큰 없이는 일정과 카테고리를 볼 수 없다', async () => {
    const session = await login('minji@example.com');
    const headers = { Cookie: session.headers.getSetCookie()[0].split(';')[0] };
    must(await api('POST', '/api/auth/refresh', { headers }), 200);
    must(await api('POST', '/api/auth/logout', { headers }), 204);
    denied(await api('POST', '/api/auth/refresh', { headers }), 401, 'UNAUTHENTICATED');
    for (const path of [S, '/api/categories']) denied(await api('GET', path), 401, 'UNAUTHENTICATED');
  });
  await step('예외 4: 시간을 비우고 12/18~12/18로 저장하면 종일 일정이 된다', async () => {
    matches(await minji.create('종일 일정', allDay('2026-12-18')), allDay('2026-12-18'));
  });
}

async function sc02(step) {
  let { minji, ids } = await start();
  await step("1. '지연' 필터에 보고서 제출 1건이 나온다", async () => {
    equal(await minji.titles('status=overdue'), ['보고서 제출']);
  });
  await step("2. 완료로 표시하면 '완료'가 되고 '지연' 목록은 0건이다", async () => {
    await minji.complete(ids.report, 1);
    equal((await minji.current('보고서 제출')).status, 'completed');
    equal(await minji.titles('status=overdue'), []);
  });
  await step("3. 일자를 12/16으로 바꾸면 확인 없이 저장되고 '완료'가 유지된다", async () => {
    must(await minji.patch(ids.report, allDay('2026-12-16')), 200);
    matches(await minji.current('보고서 제출'), { startDate: '2026-12-16', status: 'completed' });
  });
  await step("4. 완료를 해제하면 '진행 중'이 된다", async () => {
    must(await minji.send('DELETE', `${S}/${ids.report}/completions/1`), 204);
    equal((await minji.current('보고서 제출')).status, 'in_progress');
  });
  await step('예외 5: 종료를 12/17 09:00로 입력하면 이유와 함께 거부되고 12/16 그대로이다', async () => {
    await unchanged(minji, ids.meeting, async () => {
      invalid(await minji.patch(ids.meeting, timed('2026-12-17', '09:30', '09:00')), 'endTime');
    });
  });
  await step("5. 팀 회의를 12/17로 바꾸면 '시작 전'이 되고 목록과 캘린더의 날짜가 바뀐다", async () => {
    equal((await minji.current('팀 회의')).status, 'in_progress');
    must(await minji.patch(ids.meeting, timed('2026-12-17', '09:30', '11:00')), 200);
    matches(await minji.current('팀 회의'), { startDate: '2026-12-17', status: 'upcoming' });
    equal(starts(await minji.december(), '팀 회의'), ['2026-12-17']);
  });
  await step("6. 치과의 카테고리를 '업무'로 바꾸면 캘린더의 카테고리도 바뀐다", async () => {
    equal(find(await minji.december(), '치과').category.name, '기본');
    must(await minji.patch(ids.dentist, { categoryId: minji.work }), 200);
    equal(find(await minji.december(), '치과').category.name, '업무');
  });
  await step('7. 치과를 삭제하면 목록과 캘린더에서 사라진다', async () => {
    must(await minji.remove(ids.dentist), 204);
    equal((await minji.titles()).includes('치과'), false);
    equal(find(await minji.december(), '치과'), undefined);
  });
  await step('완료 결과: 보고서 제출 진행 중, 주간 운동 그대로, 팀 회의 시작 전', async () => {
    const result = (await minji.list()).map(({ title, representativeOccurrence: { startDate, status } }) => [title, startDate, status]);
    equal(result, [
      ['보고서 제출', '2026-12-16', 'in_progress'], ['주간 운동', '2026-12-16', 'upcoming'], ['팀 회의', '2026-12-17', 'upcoming'],
    ]);
  });
  ({ minji, ids } = await start());
  await step("예외: 그대로 두면 팀 회의는 12/16 11:00 정각에 '지연'이 된다", async () => {
    now = '2026-12-16T10:59';
    equal((await minji.current('팀 회의')).status, 'in_progress');
    now = '2026-12-16T11:00';
    equal((await minji.current('팀 회의')).status, 'overdue');
  });
}

async function sc03(step) {
  const { minji, ids } = await start();
  const english = { ...timed('2026-12-17', '20:00', '21:00'), recurrence: 'weekly' };
  await step('예외 1: 반복 종료일이 시작일자보다 빠르면(12/16) 거부된다', async () => {
    invalid(await minji.send('POST', S, { title: '영어 수업', ...english, recurrenceEndDate: '2026-12-16' }), 'recurrenceEndDate');
  });
  let lesson;
  await step('1. 영어 수업은 12/17, 12/24, 12/31, 1/7의 4회차이다', async () => {
    lesson = await minji.create('영어 수업', { ...english, recurrenceEndDate: '2027-01-07' });
    equal(await dates(minji, lesson.id), ['2026-12-17', '2026-12-24', '2026-12-31', '2027-01-07']);
  });
  await step('2. 월말 정산은 1/31, 2/28, 3/31, 4/30에 나타나고 이후에도 계속된다', async () => {
    const closing = await minji.create('월말 정산', { ...allDay('2027-01-31'), recurrence: 'monthly', recurrenceEndDate: null });
    equal(await dates(minji, closing.id, 5), ['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30', '2027-05-31']);
    must(await minji.send('GET', `${S}/${closing.id}?occurrenceNo=600`), 200);
  });
  await step('3. 목록에 영어 수업과 월말 정산이 첫 회차 기준으로 1건씩 나온다', async () => {
    equal(await minji.titles(), ['보고서 제출', '팀 회의', '주간 운동', '영어 수업', '치과', '월말 정산']);
    matches(await minji.current('영어 수업'), { startDate: '2026-12-17', startTime: '20:00' });
    equal((await minji.current('월말 정산')).startDate, '2027-01-31');
  });
  await step('4. 영어 수업이 12월에는 17, 24, 31일에, 1월에는 7일에 나타난다', async () => {
    equal(starts(await minji.december(), '영어 수업'), ['2026-12-17', '2026-12-24', '2026-12-31']);
    equal(starts(await minji.calendar('2027-01-01', '2027-01-31'), '영어 수업'), ['2027-01-07']);
  });
  await step("5. 12/16 20:30에 주간 운동은 3회차 기준 '지연'이다", async () => {
    now = '2026-12-16T20:30';
    matches(await minji.current('주간 운동'), { occurrenceNo: 3, startDate: '2026-12-16', status: 'overdue' });
  });
  await step("6. 3회차를 완료하면 그 회차만 '완료'이고 목록은 4회차 12/23 19:00 '시작 전'이다", async () => {
    await minji.complete(ids.exercise, 3);
    equal(await states(minji, ids.exercise, 5), ['completed', 'completed', 'completed', 'upcoming', 'upcoming']);
    matches(await minji.current('주간 운동'), { occurrenceNo: 4, startDate: '2026-12-23', startTime: '19:00', status: 'upcoming' });
  });
  await step('예외: 3일 일정은 매일 반복할 수 없고 매주 반복할 수 있다', async () => {
    const trip = { title: '3일 일정', ...allDay('2026-12-21', '2026-12-23') };
    invalid(await minji.send('POST', S, { ...trip, recurrence: 'daily' }), 'recurrence');
    must(await minji.send('POST', S, { ...trip, recurrence: 'weekly' }), 201);
  });
  await step('예외: 24시간 일정은 매일 반복할 수 있고 25시간은 할 수 없다', async () => {
    const day = { title: '당직', ...timed('2026-12-17', '22:00', '22:00', '2026-12-18'), recurrence: 'daily' };
    must(await minji.send('POST', S, day), 201);
    invalid(await minji.send('POST', S, { ...day, endTime: '23:00' }), 'recurrence');
  });
  await step('예외: 1/30~1/31의 매월 반복은 2/28~3/1, 3/30~3/31로 이어진다', async () => {
    const { id } = await minji.create('월말 이틀', { ...allDay('2027-01-30', '2027-01-31'), recurrence: 'monthly' });
    equal((await occurrences(minji, id, 3)).map((item) => [item.startDate, item.endDate]), [
      ['2027-01-30', '2027-01-31'], ['2027-02-28', '2027-03-01'], ['2027-03-30', '2027-03-31'],
    ]);
  });
  await step('예외: 2028-02-29의 매년 반복은 2029년에 2/28이다', async () => {
    const { id } = await minji.create('윤일', { ...allDay('2028-02-29'), recurrence: 'yearly' });
    equal(await dates(minji, id, 5), ['2028-02-29', '2029-02-28', '2030-02-28', '2031-02-28', '2032-02-29']);
  });
  await step("예외: 영어 수업의 4회차를 모두 완료하면 1/7 기준 '완료' 1건이다", async () => {
    await minji.complete(lesson.id, 1, 2, 3, 4);
    equal((await minji.titles()).filter((title) => title === '영어 수업').length, 1);
    matches(await minji.current('영어 수업'), { occurrenceNo: 4, startDate: '2027-01-07', status: 'completed' });
  });
}

async function sc04(step, uiOnly) {
  let { minji, ids } = await start();
  const thursday = { startDate: '2026-12-03', endDate: '2026-12-03' };
  uiOnly('1. 수정을 시작하면 모든 회차에 적용된다는 것을 알 수 있다');
  await step("2. 시간을 18:00~19:00로 바꾸면 확인 없이 모든 회차가 바뀌고 '완료'가 유지된다", async () => {
    must(await minji.patch(ids.exercise, { startTime: '18:00', endTime: '19:00' }), 200);
    const all = await occurrences(minji, ids.exercise, 5);
    equal(all.map((item) => `${item.startTime}~${item.endTime}`), Array(5).fill('18:00~19:00'));
    equal(all.map((item) => item.status), ['completed', 'completed', 'upcoming', 'upcoming', 'upcoming']);
  });
  await step('3. 반복 종료일을 12/30으로 지정하면 5회차만 남고 완료 기록은 유지된다', async () => {
    must(await minji.patch(ids.exercise, { recurrenceEndDate: '2026-12-30' }), 200);
    equal(await dates(minji, ids.exercise), ['2026-12-02', '2026-12-09', '2026-12-16', '2026-12-23', '2026-12-30']);
    equal((await states(minji, ids.exercise)).slice(0, 2), ['completed', 'completed']);
  });
  await step('4. 시작일자를 12/3으로 바꾸면 완료 기록 2개의 초기화 확인을 요청하고 아무것도 바꾸지 않는다', async () => {
    await unchanged(minji, ids.exercise, async () => needsReset(await minji.patch(ids.exercise, thursday), 2));
  });
  await step("예외 4: 반복 유형을 '매일'이나 '없음'으로 바꿔도 같은 확인을 요청한다", async () => {
    await unchanged(minji, ids.exercise, async () => {
      needsReset(await minji.patch(ids.exercise, { recurrence: 'daily' }), 2);
      needsReset(await minji.patch(ids.exercise, { recurrence: 'none', recurrenceEndDate: null }), 2);
    });
  });
  await step('예외 4: 시작일자가 12/31이면 반복 종료일보다 늦어 거부된다', async () => {
    await unchanged(minji, ids.exercise, async () => {
      const late = { startDate: '2026-12-31', endDate: '2026-12-31', resetCompletions: true };
      invalid(await minji.patch(ids.exercise, late), 'recurrenceEndDate');
    });
  });
  await step("5. 확인하면 12/3, 10, 17, 24의 4회차가 되고 기록이 사라지며 목록은 1회차 '지연'이다", async () => {
    must(await minji.patch(ids.exercise, { ...thursday, resetCompletions: true }), 200);
    equal(await dates(minji, ids.exercise), ['2026-12-03', '2026-12-10', '2026-12-17', '2026-12-24']);
    equal((await states(minji, ids.exercise)).includes('completed'), false);
    equal((await minji.get(ids.exercise)).recurrenceEndDate, '2026-12-30');
    matches(await minji.current('주간 운동'), { occurrenceNo: 1, startDate: '2026-12-03', startTime: '18:00', status: 'overdue' });
  });
  await step('예외 4: 완료 기록이 없으면 확인 없이 저장된다', async () => {
    must(await minji.patch(ids.exercise, { startDate: '2026-12-04', endDate: '2026-12-04' }), 200);
    equal((await dates(minji, ids.exercise))[0], '2026-12-04');
  });
  ({ minji, ids } = await start());
  await step('예외 3: 반복 종료일을 12/8로 지정하면 1회차만 남고 2회차의 기록만 삭제된다', async () => {
    must(await minji.patch(ids.exercise, { recurrenceEndDate: '2026-12-08' }), 200);
    equal(await dates(minji, ids.exercise), ['2026-12-02']);
    matches(await minji.current('주간 운동'), { occurrenceNo: 1, status: 'completed' });
    // 종료일을 다시 없애도 2회차의 기록은 돌아오지 않는다
    must(await minji.patch(ids.exercise, { recurrenceEndDate: null }), 200);
    equal(await states(minji, ids.exercise, 2), ['completed', 'overdue']);
  });
  await step('예외: 삭제하면 완료한 회차를 포함해 일정 전체가 사라진다', async () => {
    must(await minji.remove(ids.exercise), 204);
    equal(find(await minji.december(), '주간 운동'), undefined);
    notFound(await minji.send('GET', `${S}/${ids.exercise}?occurrenceNo=1`));
  });
}

async function sc05(step, uiOnly) {
  const startWithSettlement = async () => {
    const context = await start();
    const { junho, ids } = context;
    ids.settlement = (await junho.create('월간 결산', {
      ...timed('2026-10-15', '14:00', '15:00'), categoryId: junho.work, recurrence: 'monthly', recurrenceEndDate: '2027-03-15',
    })).id;
    await junho.complete(ids.settlement, 1, 2, 3);
    return context;
  };
  let { minji, junho, ids } = await startWithSettlement();
  await step('1. 고객사 방문을 12/18 13:00에 놓으면 13:00~15:00가 되고 다시 조회해도 같다', async () => {
    must(await junho.move(ids.visit, 1, '2026-12-18', '13:00'), 200);
    matches(await junho.get(ids.visit), timed('2026-12-18', '13:00', '15:00'));
  });
  await step('2. 12/22에 놓으면 날짜만 바뀐다', async () => {
    must(await junho.move(ids.visit, 1, '2026-12-22', '13:00'), 200);
    matches(await junho.get(ids.visit), timed('2026-12-22', '13:00', '15:00'));
  });
  await step('3. 출장을 12/28에 놓으면 12/28~12/30 종일이 된다', async () => {
    must(await junho.move(ids.trip, 1, '2026-12-28', null), 200);
    matches(await junho.get(ids.trip), allDay('2026-12-28', '2026-12-30'));
  });
  await step('4. 월간 결산의 1/15 회차를 1/20에 놓으면 기록 3개의 초기화 확인을 요청하고 그대로 둔다', async () => {
    equal((await occurrences(junho, ids.settlement))[3].startDate, '2027-01-15');
    await unchanged(junho, ids.settlement, async () => {
      needsReset(await junho.move(ids.settlement, 4, '2027-01-20', '14:00'), 3);
    });
  });
  await step("5. 확인하면 매월 20일의 6회차가 되고 반복 종료일은 3/20, 기록은 사라지며 목록은 10/20 '지연'이다", async () => {
    must(await junho.move(ids.settlement, 4, '2027-01-20', '14:00', { resetCompletions: true }), 200);
    const all = await occurrences(junho, ids.settlement);
    equal(all.map((item) => item.startDate), ['2026-10-20', '2026-11-20', '2026-12-20', '2027-01-20', '2027-02-20', '2027-03-20']);
    equal(all.every((item) => item.startTime === '14:00' && item.endTime === '15:00' && item.status !== 'completed'), true);
    equal((await junho.get(ids.settlement)).recurrenceEndDate, '2027-03-20');
    matches(await junho.current('월간 결산'), { occurrenceNo: 1, startDate: '2026-10-20', status: 'overdue' });
  });
  ({ minji, junho, ids } = await startWithSettlement());
  await step('예외 4: 같은 날 16:00에 놓으면 확인 없이 모든 회차가 16:00~17:00가 되고 나머지는 유지된다', async () => {
    must(await junho.move(ids.settlement, 4, '2027-01-15', '16:00'), 200);
    const all = await occurrences(junho, ids.settlement);
    equal(all.length, 6);
    equal(all.every((item) => item.startTime === '16:00' && item.endTime === '17:00'), true);
    equal(all.slice(0, 3).map((item) => item.status), Array(3).fill('completed'));
    equal((await junho.get(ids.settlement)).recurrenceEndDate, '2027-03-15');
  });
  await step('예외: 3/15 회차를 앞 달 칸 2/28에 놓으면 첫 회차는 2026-12-28, 이후 매월 28일이다', async () => {
    const { id } = await junho.create('매월 15일', { ...timed('2027-01-15', '10:00', '11:00'), recurrence: 'monthly' });
    must(await junho.move(id, 3, '2027-02-28', '10:00'), 200);
    equal(await dates(junho, id, 4), ['2026-12-28', '2027-01-28', '2027-02-28', '2027-03-28']);
  });
  await step('예외: 1/31 시작 일정의 2/28 회차를 15:00에 놓으면 기준일 31일이 유지된다', async () => {
    const { id } = await junho.create('매월 31일', { ...timed('2027-01-31', '10:00', '11:00'), recurrence: 'monthly' });
    must(await junho.move(id, 2, '2027-02-28', '15:00'), 200);
    equal((await occurrences(junho, id, 3)).map((item) => `${item.startDate} ${item.startTime}`), [
      '2027-01-31 15:00', '2027-02-28 15:00', '2027-03-31 15:00',
    ]);
  });
  await step('예외: 주간 운동의 12/16 회차를 12/17로 옮기고 확인하면 12/3부터 시작하고 기록 2개가 사라진다', async () => {
    needsReset(await minji.move(ids.exercise, 3, '2026-12-17', '19:00'), 2);
    must(await minji.move(ids.exercise, 3, '2026-12-17', '19:00', { resetCompletions: true }), 200);
    equal(await dates(minji, ids.exercise, 3), ['2026-12-03', '2026-12-10', '2026-12-17']);
    equal((await states(minji, ids.exercise, 3)).includes('completed'), false);
  });
  await step('예외: 공유받은 일정은 옮길 수 없다', async () => {
    await share(minji, junho, [junho.work]);
    await unchanged(junho, ids.visit, async () => notFound(await minji.move(ids.visit, 1, '2026-12-18', '13:00')));
  });
  uiOnly('예외: 저장에 실패하면 일정이 원래 위치로 돌아가고 실패를 알린다');
}

async function sc06(step, uiOnly) {
  const startPhone = async () => {
    const context = await start();
    must(await context.minji.patch(context.ids.exercise, { recurrenceEndDate: '2026-12-30' }), 200);
    return context;
  };
  let { minji, ids } = await startPhone();
  const thursday = { startDate: '2026-12-03', endDate: '2026-12-03' };
  const moved = { ...thursday, recurrenceEndDate: '2026-12-31' };
  uiOnly('1. 360px에서 가로 스크롤 없이 7개 요일과 일정 제목이 보인다');
  uiOnly('2. 치과를 터치로 끌어도 옮겨지지 않는다');
  await step('3. 수정으로 치과를 12/21 16:00~17:00로 바꾸면 목록과 캘린더에서 옮겨진다', async () => {
    must(await minji.patch(ids.dentist, timed('2026-12-21', '16:00', '17:00')), 200);
    matches(await minji.current('치과'), timed('2026-12-21', '16:00', '17:00'));
    equal(starts(await minji.december(), '치과'), ['2026-12-21']);
  });
  await step('4. 주간 운동의 시작일자와 반복 종료일을 함께 바꾸면 확인을 요청하고 모두 그대로 둔다', async () => {
    await unchanged(minji, ids.exercise, async () => needsReset(await minji.patch(ids.exercise, moved), 2));
  });
  await step('5. 확인하면 12/3, 10, 17, 24, 31의 5회차가 되고 기록 2개가 사라진다', async () => {
    must(await minji.patch(ids.exercise, { ...moved, resetCompletions: true }), 200);
    equal(await dates(minji, ids.exercise), ['2026-12-03', '2026-12-10', '2026-12-17', '2026-12-24', '2026-12-31']);
    equal((await states(minji, ids.exercise)).includes('completed'), false);
  });
  ({ minji, ids } = await startPhone());
  await step('예외 4: 반복 종료일을 바꾸지 않으면 4회차가 된다', async () => {
    must(await minji.patch(ids.exercise, { ...thursday, resetCompletions: true }), 200);
    equal(await dates(minji, ids.exercise), ['2026-12-03', '2026-12-10', '2026-12-17', '2026-12-24']);
  });
}

async function sc07(step, uiOnly) {
  const { minji, junho, ids } = await start();
  const message = `${'가 '.repeat(99)}나나`; // 공백을 포함해 200자
  await step('예외 1: 201자이거나 공백뿐인 이유는 거부된다', async () => {
    invalid(await minji.ask('junho@example.com', `${message}다`), 'message');
    invalid(await minji.ask('junho@example.com', '   '), 'message');
  });
  await step('예외 1: 자신이나 가입되지 않은 이메일로는 이유와 함께 거부되고 요청이 생기지 않는다', async () => {
    invalid(await minji.ask('minji@example.com'), 'ownerEmail');
    denied(await minji.ask('nobody@example.com'), 404, 'USER_NOT_FOUND', 'ownerEmail');
    equal(await minji.requests('sent'), []);
  });
  let request;
  await step("1. 200자의 이유로 요청하면 '대기' 요청이 생기고 보낸 요청에서 볼 수 있다", async () => {
    request = must(await minji.ask('junho@example.com', message), 201);
    equal((await minji.requests('sent')).map((item) => [item.id, item.status]), [[request.id, 'pending']]);
  });
  await step("예외 1: '대기' 중인 준호에게 다시 요청하면 거부된다", async () => {
    denied(await minji.ask('junho@example.com'), 409, 'SHARE_REQUEST_ALREADY_PENDING', 'ownerEmail');
    equal((await minji.requests('sent')).length, 1);
  });
  await step('2. 준호는 요청자와 200자 메시지 전체를 볼 수 있다', async () => {
    const [received] = await junho.requests('received');
    equal([received.requester.name, received.message], ['민지', message]);
  });
  await step("예외 3: 카테고리 없는 승인, 민지의 직접 승인, 민지의 카테고리로 승인은 거부되고 '대기' 그대로이다", async () => {
    invalid(await junho.approve(request.id, []), 'categoryIds');
    notFound(await minji.approve(request.id, [junho.work]));
    notFound(await junho.approve(request.id, [minji.work]));
    notFound(await junho.approve(request.id, [junho.work, minji.work]));
    equal((await junho.requests('received'))[0].status, 'pending');
    equal((await junho.shares()).asOwner, []);
  });
  await step("3. '업무'만 승인하면 요청은 '승인', 공유는 '공유 중'이 된다", async () => {
    must(await junho.approve(request.id, [junho.work]), 204);
    equal((await junho.requests('received'))[0].status, 'approved');
    equal((await junho.shares()).asOwner.map((item) => [item.viewer.name, item.category.name, item.status]), [['민지', '업무', 'active']]);
  });
  await step('예외 3: 처리한 요청을 다시 승인하거나 거절할 수 없다', async () => {
    denied(await junho.approve(request.id, [junho.basic]), 409, 'SHARE_REQUEST_ALREADY_PROCESSED');
    denied(await junho.reject(request.id), 409, 'SHARE_REQUEST_ALREADY_PROCESSED');
  });
  await step("4. 민지의 요청은 '승인'이고 목록은 6건이며 준호의 일정에만 '준호'가 표시된다", async () => {
    equal((await minji.requests('sent'))[0].status, 'approved');
    equal((await minji.list()).map((item) => [item.title, item.ownerName]), [
      ['보고서 제출', null], ['팀 회의', null], ['주간 운동', null], ['고객사 방문', '준호'], ['치과', null], ['출장', '준호'],
    ]);
  });
  await step('5. 12월 캘린더에 고객사 방문은 17일, 출장은 21~23일이고 남의 일정으로 구분된다', async () => {
    const month = await minji.december();
    matches(find(month, '고객사 방문'), { isOwner: false, occurrences: [{ startDate: '2026-12-17', endDate: '2026-12-17' }] });
    matches(find(month, '출장'), { isOwner: false, occurrences: [{ startDate: '2026-12-21', endDate: '2026-12-23' }] });
    equal(find(month, '팀 회의').isOwner, true);
  });
  await step('6. 민지는 고객사 방문의 내용을 볼 수 있다', async () => {
    matches(await minji.get(ids.visit), { isOwner: false, ownerName: '준호', ...timed('2026-12-17', '10:00', '12:00') });
  });
  await step("예외 6: 민지의 수정, 삭제, 완료 표시는 거부되고 일정은 '시작 전' 그대로이다", async () => {
    await unchanged(junho, ids.visit, async () => {
      notFound(await minji.patch(ids.visit, { title: '바꾼 제목' }));
      notFound(await minji.remove(ids.visit));
      notFound(await minji.send('PUT', `${S}/${ids.visit}/completions/1`));
    });
    equal((await junho.current('고객사 방문')).status, 'upcoming');
  });
  await step('NFR-02: 공유받지 않은 병원 진료는 ID를 알아도 볼 수 없다', async () => {
    notFound(await minji.send('GET', `${S}/${ids.hospital}`));
  });
  await step("7. 공유를 취소하면 '취소됨'이 되고 자신의 일정 4건만 나온다", async () => {
    const [received] = (await minji.shares()).asViewer;
    must(await minji.send('POST', `/api/shares/${received.id}/cancel`), 204);
    equal((await minji.shares()).asViewer.map((item) => item.status), ['cancelled']);
    equal(await minji.titles(), ['보고서 제출', '팀 회의', '주간 운동', '치과']);
    notFound(await minji.send('GET', `${S}/${ids.visit}`));
  });
  await step("완료 결과: 요청은 '승인' 그대로이고 준호의 일정 3건도 그대로이다", async () => {
    equal((await minji.requests('sent'))[0].status, 'approved');
    equal(await junho.titles(), ['고객사 방문', '병원 진료', '출장']);
  });
  uiOnly('6~7. 수정, 삭제, 완료 버튼이 없고 드래그되지 않으며, 취소 전에 확인한다');
}

async function sc08(step, uiOnly) {
  const startShared = async () => {
    const context = await start();
    await share(context.minji, context.junho, [context.junho.basic, context.junho.work]);
    return context;
  };
  let { minji, junho } = await startShared();
  const shareStates = async () =>
    Object.fromEntries((await junho.shares()).asOwner.map((item) => [item.category.name, item.status]));
  const sharedNames = async () =>
    (await junho.categories()).myCategories.map((item) => [item.name, item.sharedWith.map((user) => user.name)]);

  await step("1. 공유 현황에 '기본'과 '업무'가 민지에게 공유 중이다", async () => {
    equal(await shareStates(), { 기본: 'active', 업무: 'active' });
    equal((await minji.titles()).includes('병원 진료'), true);
  });
  await step("2. '기본'의 공유를 중단하면 '기본'만 '중단됨'이 된다", async () => {
    const basic = (await junho.shares()).asOwner.find((item) => item.category.name === '기본');
    must(await junho.send('POST', `/api/shares/${basic.id}/stop`), 204);
    equal(await shareStates(), { 기본: 'stopped', 업무: 'active' });
  });
  uiOnly('2. 공유를 중단하기 전에 확인한다');
  await step('3. 민지의 목록에서 병원 진료만 사라진다', async () => {
    equal(await minji.titles(), ['보고서 제출', '팀 회의', '주간 운동', '고객사 방문', '치과', '출장']);
  });
  let request;
  await step("4. 민지가 새로 요청하면 '대기' 요청이 생긴다", async () => {
    request = must(await minji.ask('junho@example.com'), 201);
    equal(request.status, 'pending');
  });
  await step("5. 이미 공유 중인 '업무'는 구분되고, 선택해도 승인되지 않는다", async () => {
    equal(await sharedNames(), [['기본', []], ['업무', ['민지']]]);
    denied(await junho.approve(request.id, [junho.basic, junho.work]), 409, 'CATEGORY_ALREADY_SHARED');
    equal((await junho.requests('received'))[0].status, 'pending');
    equal(await shareStates(), { 기본: 'stopped', 업무: 'active' });
  });
  await step("6. 거절하면 요청은 '거절'이 되고 새 공유는 생기지 않는다", async () => {
    must(await junho.reject(request.id), 204);
    equal((await junho.requests('received'))[0].status, 'rejected');
    equal((await junho.shares()).asOwner.length, 2);
  });
  await step("7. 민지는 '거절' 상태를 보고 거절 사유는 없다", async () => {
    const [sent] = await minji.requests('sent');
    equal(sent.status, 'rejected');
    equal(Object.keys(sent).sort(), ['id', 'message', 'owner', 'requester', 'status']);
  });
  await step('완료 결과: 준호의 일정 3건은 그대로이다', async () => {
    equal(await junho.titles(), ['고객사 방문', '병원 진료', '출장']);
  });
  await step("예외 7·6: 다시 요청할 수 있고, '기본'을 승인하면 병원 진료가 다시 보인다", async () => {
    const again = must(await minji.ask('junho@example.com'), 201);
    must(await junho.approve(again.id, [junho.basic]), 204);
    equal((await minji.titles()).includes('병원 진료'), true);
    equal((await junho.shares()).asOwner.map((item) => item.status).sort(), ['active', 'active', 'stopped']);
  });
  ({ minji, junho } = await startShared());
  await step('예외 2: 모두 공유 중일 때 온 요청은 승인할 카테고리가 없고 거절만 할 수 있다', async () => {
    const extra = must(await minji.ask('junho@example.com'), 201);
    equal(await sharedNames(), [['기본', ['민지']], ['업무', ['민지']]]);
    for (const id of [junho.basic, junho.work]) denied(await junho.approve(extra.id, [id]), 409, 'CATEGORY_ALREADY_SHARED');
    must(await junho.reject(extra.id), 204);
  });
}

async function sc09(step) {
  const { minji, junho, ids } = await start();
  await share(minji, junho, [junho.work]);
  const seen = () => minji.titles(`userId=${junho.id}`);
  const sharedWith = async (name) =>
    (await junho.categories()).myCategories.find((item) => item.name === name).sharedWith.map((user) => user.name);
  const review = timed('2026-12-18', '10:00', '11:00');
  let created;
  await step("1. 저장 화면에 쓸 카테고리 목록에서 '업무'가 민지에게 공유 중임을 알 수 있다", async () => {
    equal([await sharedWith('업무'), await sharedWith('기본')], [['민지'], []]);
  });
  await step('2. 계약 검토를 저장하면 새 승인 없이 민지에게 보인다', async () => {
    created = await junho.create('계약 검토', { ...review, categoryId: junho.work });
    equal(await seen(), ['고객사 방문', '계약 검토', '출장']);
  });
  await step("3. 병원 진료를 '업무'로 옮기면 민지에게 보인다", async () => {
    must(await junho.patch(ids.hospital, { categoryId: junho.work }), 200);
    equal(await seen(), ['고객사 방문', '병원 진료', '계약 검토', '출장']);
  });
  await step("4. 고객사 방문을 '기본'으로 옮기면 민지에게만 보이지 않는다", async () => {
    must(await junho.patch(ids.visit, { categoryId: junho.basic }), 200);
    equal(await seen(), ['병원 진료', '계약 검토', '출장']);
    equal((await junho.titles()).includes('고객사 방문'), true);
  });
  await step('5. 계약 검토를 삭제하면 두 사람 모두에게 보이지 않는다', async () => {
    must(await junho.remove(created.id), 204);
    equal((await junho.titles()).includes('계약 검토'), false);
    equal(await seen(), ['병원 진료', '출장']);
  });
  await step("예외 1: 카테고리를 고르지 않으면 '기본'에 저장되어 민지에게 보이지 않는다", async () => {
    equal((await junho.create('개인 약속', review)).category.name, '기본');
    equal(await seen(), ['병원 진료', '출장']);
  });
  await step("예외: '기본'도 공유하면 카테고리를 고르지 않은 일정도 공유되고 공유 중으로 표시된다", async () => {
    await share(minji, junho, [junho.basic]);
    equal(await sharedWith('기본'), ['민지']);
    await junho.create('새 약속', timed('2026-12-18', '12:00', '13:00'));
    equal((await seen()).includes('새 약속'), true);
  });
}

async function sc10(step) {
  const { minji, junho } = await start();
  await share(minji, junho, [junho.work]);
  const before = await minji.list();
  const both = `userId=${minji.id}&userId=${junho.id}&categoryId=${minji.work}`;
  const cases = [
    ['1. 조건 없음', '', '보고서 제출, 팀 회의, 주간 운동, 고객사 방문, 치과, 출장'],
    ["2. 사용자 {나, 준호} + 카테고리 {내 '업무'}", both, '보고서 제출, 팀 회의, 고객사 방문, 출장'],
    ['3. 2에 상태 {시작 전}을 더함', `${both}&status=upcoming`, '고객사 방문, 출장'],
    ['4. 3에 기간 12/17~12/18을 더함', `${both}&status=upcoming&startDate=2026-12-17&endDate=2026-12-18`, '고객사 방문'],
    ['5. 내림차순', 'order=desc', '출장, 치과, 고객사 방문, 주간 운동, 팀 회의, 보고서 제출'],
    ["예외: 카테고리 {내 '업무'}만", `categoryId=${minji.work}`, '보고서 제출, 팀 회의'],
    ['예외: 사용자 {준호}만', `userId=${junho.id}`, '고객사 방문, 출장'],
    ['예외: 상태 {지연, 진행 중}', 'status=overdue&status=in_progress', '보고서 제출, 팀 회의'],
    ['예외: 기간 12/16~12/16', 'startDate=2026-12-16&endDate=2026-12-16', '팀 회의, 주간 운동'],
    ['예외: 기간 12/9~12/9', 'startDate=2026-12-09&endDate=2026-12-09', '주간 운동'],
    ['예외: 기간 12/9~12/9 + 상태 {시작 전}', 'startDate=2026-12-09&endDate=2026-12-09&status=upcoming', ''],
    ['예외: 시작일 12/18만', 'startDate=2026-12-18', '치과, 출장, 주간 운동'],
  ];
  for (const [name, query, expected] of cases) {
    await step(`${name} → ${expected || '0건'}`, async () => equal((await minji.titles(query)).join(', '), expected));
  }
  await step("예외: 기간 12/9~12/9에서 주간 운동의 대표는 2회차 '완료'이다", async () => {
    matches(await minji.current('주간 운동', 'startDate=2026-12-09&endDate=2026-12-09'), { occurrenceNo: 2, status: 'completed' });
  });
  await step('예외: 시작일 12/18만 입력하면 주간 운동의 대표는 12/23 회차이다', async () => {
    equal((await minji.current('주간 운동', 'startDate=2026-12-18')).startDate, '2026-12-23');
  });
  await step('예외: 시작일이 종료일보다 늦으면 이유와 함께 거부된다', async () => {
    invalid(await minji.send('GET', `${S}?startDate=2026-12-19&endDate=2026-12-18`), 'startDate');
  });
  await step('완료 결과: 일정 데이터는 바뀌지 않는다', async () => equal(await minji.list(), before));
}

async function sc11(step, uiOnly) {
  const { minji, junho } = await start();
  await share(minji, junho, [junho.work]);
  const filter = `userId=${minji.id}&userId=${junho.id}&categoryId=${minji.work}`;
  const before = await minji.list();
  await step('1. 12월 월뷰: 주간 운동은 2, 9, 16, 23, 30일, 출장은 21~23일이다', async () => {
    const month = await minji.december();
    equal(starts(month, '주간 운동'), ['2026-12-02', '2026-12-09', '2026-12-16', '2026-12-23', '2026-12-30']);
    matches(find(month, '출장').occurrences, [{ startDate: '2026-12-21', endDate: '2026-12-23' }]);
  });
  await step('1. 카테고리 이름과 소유 여부로 첫 글자와 색을 구분할 수 있다', async () => {
    const marks = Object.fromEntries((await minji.december()).map((item) => [item.title, [item.category.name, item.isOwner]]));
    equal(marks, {
      '보고서 제출': ['업무', true], '팀 회의': ['업무', true], '주간 운동': ['기본', true], 치과: ['기본', true],
      '고객사 방문': ['업무', false], 출장: ['업무', false],
    });
  });
  await step("예외: 주간 운동의 2일과 9일은 '완료', 16일부터는 '시작 전'이다", async () => {
    equal(find(await minji.december(), '주간 운동').occurrences.map((item) => item.status), [
      'completed', 'completed', 'upcoming', 'upcoming', 'upcoming',
    ]);
  });
  await step("2. 사용자 {나, 준호} + 카테고리 {내 '업무'}: SC-10의 2단계와 같은 4건이다", async () => {
    equal(names(await minji.calendar('2026-12-01', '2026-12-31', filter)), sorted('보고서 제출', '팀 회의', '고객사 방문', '출장'));
  });
  await step("예외 2: 준호의 '업무'만 고르면 고객사 방문과 출장만 나온다", async () => {
    equal(names(await minji.calendar('2026-12-01', '2026-12-31', `categoryId=${junho.work}`)), sorted('고객사 방문', '출장'));
  });
  await step('3. 주뷰 12/13~12/19: 보고서 제출 종일, 팀 회의 09:30~11:00, 고객사 방문 10:00~12:00', async () => {
    const week = await minji.calendar('2026-12-13', '2026-12-19', filter);
    equal(names(week), sorted('보고서 제출', '팀 회의', '고객사 방문'));
    matches(find(week, '보고서 제출').occurrences, [allDay('2026-12-15')]);
    matches(find(week, '팀 회의').occurrences, [timed('2026-12-16', '09:30', '11:00')]);
    matches(find(week, '고객사 방문').occurrences, [timed('2026-12-17', '10:00', '12:00')]);
  });
  await step('예외 3: 다음 주 12/20~12/26에는 같은 필터로 출장만 나온다', async () => {
    equal(names(await minji.calendar('2026-12-20', '2026-12-26', filter)), ['출장']);
  });
  await step('4. 일뷰 12/17에는 고객사 방문만 나온다', async () => {
    equal(names(await minji.calendar('2026-12-17', '2026-12-17', filter)), ['고객사 방문']);
  });
  await step('1. 출장은 가운데 날인 12/22만 조회해도 나온다', async () => {
    equal(names(await minji.calendar('2026-12-22', '2026-12-22')), ['출장']);
  });
  await step('6. 2027년 1월에는 주간 운동이 6, 13, 20, 27일에 나온다', async () => {
    const january = await minji.calendar('2027-01-01', '2027-01-31');
    equal(names(january), ['주간 운동']);
    equal(starts(january, '주간 운동'), ['2027-01-06', '2027-01-13', '2027-01-20', '2027-01-27']);
  });
  await step('원칙 5.15: 앞뒤 달 칸을 포함한 42일은 조회되고 43일은 거부된다', async () => {
    await minji.calendar('2026-11-29', '2027-01-09');
    invalid(await minji.send('GET', `${S}/calendar?startDate=2026-11-29&endDate=2027-01-10`), 'endDate');
  });
  await step('완료 결과: 일정 데이터는 바뀌지 않는다', async () => equal(await minji.list(), before));
  uiOnly('3~5. 뷰를 바꿔도 선택한 날짜와 필터가 유지되고, 이전과 다음은 뷰의 단위로 움직인다');
}

// ---------- API 범위 ----------

// 명세의 들여쓰기가 일정하므로 YAML 파서 없이 주소와 메서드만 읽는다
function readOperations() {
  const operations = [];
  let path;
  for (const line of readFileSync(new URL('../swagger.yaml', import.meta.url), 'utf8').split(/\r?\n/)) {
    if (line === 'components:') break;
    path = line.match(/^ {2}(\/\S+):$/)?.[1] ?? path;
    const method = line.match(/^ {4}(get|post|put|patch|delete):$/)?.[1];
    if (method) {
      operations.push({ method: method.toUpperCase(), path, pattern: new RegExp(`^${path.replace(/\{\w+\}/g, '\\d+')}$`) });
    }
  }
  return operations;
}
const operations = readOperations();
const PUBLIC = ['/health', '/api/auth/signup', '/api/auth/login', '/api/auth/refresh', '/api/auth/logout'];

function countCalls() {
  return operations.map(({ method, path, pattern }) => {
    const matched = calls.filter((call) => call.method === method && pattern.test(call.path));
    const success = matched.filter((call) => call.status < 300).length;
    return { method, path, success, rejected: matched.length - success };
  });
}

async function common(step) {
  const { minji, junho } = await start();
  await step('상태 확인은 로그인 없이 200이고 DB 지연시간을 준다 (NFR-08)', async () => {
    const { status, checks } = must(await api('GET', '/health'), 200);
    equal([status, checks.database.status, checks.database.latencyMs >= 0], ['ok', 'ok', true]);
  });
  const secured = operations.filter((item) => !PUBLIC.includes(item.path));
  await step(`로그인이 필요한 API ${secured.length}개는 토큰이 없거나 변조되면 모두 401이다 (FR-02)`, async () => {
    const tampered = minji.token.split('.').with(1, junho.token.split('.')[1]).join('.');
    for (const { method, path } of secured) {
      for (const token of [undefined, tampered]) {
        denied(await api(method, path.replace(/\{\w+\}/g, '1'), { token }), 401, 'UNAUTHENTICATED');
      }
    }
  });
  await step(`명세의 API ${operations.length}개를 모두 한 번 이상 성공으로 호출했다`, async () => {
    equal(operations.length > 0, true);
    equal(countCalls().filter((item) => item.success === 0).map((item) => `${item.method} ${item.path}`), []);
  });
  await step('모든 호출에서 서버 오류(5xx)가 없었다', async () => {
    equal(calls.filter((call) => call.status >= 500), []);
  });
}

// ---------- 리포트 ----------

const count = (steps, result) => steps.filter((item) => item.result === result).length;
const ICON = { pass: '✅', fail: '❌', ui: '➖' };

function buildReport(seconds) {
  const all = scenarios.flatMap((item) => item.steps);
  const failed = scenarios.flatMap(({ id, steps }) => steps.filter((item) => item.result === 'fail').map((item) => ({ id, ...item })));
  const ranAt = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 16).replace('T', ' ');
  return [
    '# 사용자 시나리오 API 테스트 결과',
    '',
    '> `npm run test:scenario`가 실행할 때마다 새로 쓰는 파일이다. 직접 고치지 않는다.',
    '',
    `**결과: ${failed.length === 0 ? '✅ 모두 통과' : `❌ ${failed.length}개 실패`}** (통과 ${count(all, 'pass')}, 실패 ${failed.length}, 화면에서 확인할 것 ${count(all, 'ui')})`,
    '',
    `- 실행: ${ranAt} (한국 시간), ${seconds}초, API 호출 ${calls.length}회`,
    `- 조건: 테스트 DB, 시나리오의 기준 시각 ${BASE_TIME.replace('T', ' ')}. 기대한 결과는 \`docs/3-user-scenario.md\`를 따른다.`,
    '',
    '## 1. 요약',
    '',
    '| 시나리오 | 결과 | 통과 | 실패 | 화면에서 확인 |',
    '|---|---|---|---|---|',
    ...scenarios.map(({ id, title, steps }) =>
      `| ${id} ${title} | ${ICON[count(steps, 'fail') ? 'fail' : 'pass']} | ${count(steps, 'pass')} | ${count(steps, 'fail')} | ${count(steps, 'ui')} |`),
    '',
    '## 2. 실패한 항목',
    '',
    ...(failed.length === 0 ? ['없음', ''] : failed.flatMap((item) => [`### ${item.id} ${item.name}`, '', '```text', item.detail, '```', ''])),
    '## 3. 단계별 결과',
    '',
    '✅ 통과, ❌ 실패, ➖ API로 확인할 수 없어 화면에서 확인할 것. 번호는 시나리오의 단계이고, `예외`는 대안·예외 흐름이다.',
    '',
    ...scenarios.flatMap(({ id, title, steps }) => [`### ${id} ${title}`, '', ...steps.map((item) => `- ${ICON[item.result]} ${item.name}`), '']),
    '## 4. API별 호출 수',
    '',
    '| API | 성공 응답 | 거부 응답 |',
    '|---|---|---|',
    ...countCalls().map((item) => `| \`${item.method} ${item.path}\` | ${item.success} | ${item.rejected} |`),
    '',
  ].join('\n');
}

const startedAt = performance.now();
console.log = () => {}; // 서버의 요청 로그가 결과를 가리지 않게 한다
try {
  await scenario('SC-01', '가입해서 첫 일정을 등록하고 완료한다', sc01);
  await scenario('SC-02', '밀린 일을 정리하고 일정을 고친다', sc02);
  await scenario('SC-03', '반복되는 일을 한 번만 등록해 챙긴다', sc03);
  await scenario('SC-04', '반복 일정 전체를 고치거나 끝낸다', sc04);
  await scenario('SC-05', '캘린더에서 끌어서 일정을 옮긴다', sc05);
  await scenario('SC-06', '휴대전화에서 일정을 옮긴다', sc06);
  await scenario('SC-07', '공유를 요청해 열람하고 스스로 끝낸다', sc07);
  await scenario('SC-08', '소유자가 공유를 중단하고 새 요청을 거절한다', sc08);
  await scenario('SC-09', '공유 중인 카테고리에 일정을 추가하고 옮긴다', sc09);
  await scenario('SC-10', '목록에서 조건을 좁혀 일정을 찾는다', sc10);
  await scenario('SC-11', '월, 주, 일 단위로 바꿔 가며 일정을 본다', sc11);
  await scenario('공통', '로그인, 상태 확인, API 범위', common);
  await resetDatabase();
} finally {
  await server.close();
  await pool.end();
}

writeFileSync(REPORT, buildReport(((performance.now() - startedAt) / 1000).toFixed(1)));
const steps = scenarios.flatMap((item) => item.steps);
const failures = count(steps, 'fail');
console.info(`\n통과 ${count(steps, 'pass')}, 실패 ${failures}, 화면에서 확인 ${count(steps, 'ui')}. 리포트: backend/test/scenario-report.md`);
if (failures > 0) process.exitCode = 1;
