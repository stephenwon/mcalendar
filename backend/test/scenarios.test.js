import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { createApp } from '../src/app.js';
import {
  callApi, createClient, NO_CONTENT, NOT_FOUND, occurrenceDates, readTables, resetDatabase, seedScenario, seedShare,
  startServer, UNAUTHENTICATED,
} from './setup.js';

let now;
let server;

beforeAll(async () => {
  server = await startServer(createApp({ now: () => now }));
});
afterAll(() => server.close());

beforeEach(async () => {
  now = '2026-12-16T10:00';
  await resetDatabase();
  vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

const anonymous = (method, path, body) => callApi(server.url, method, path, { body });
const signup = (email, name) => anonymous('POST', '/api/auth/signup', { email, password: '12345678', name });
const login = (email, password = '12345678') => anonymous('POST', '/api/auth/login', { email, password });
const complete = (client, id, no) => client('PUT', `/api/schedules/${id}/completions/${no}`);
const patch = (client, id, body) => client('PATCH', `/api/schedules/${id}`, body);
const MESSAGE = '고객사 일정을 계속 보고 싶습니다.';

const list = async (client, query = '') => (await client('GET', `/api/schedules?${query}`)).body.schedules;
const titles = async (client, query) => (await list(client, query)).map((item) => item.title);
// 제목 → 대표 회차의 상태
const statuses = async (client) =>
  Object.fromEntries((await list(client)).map((item) => [item.title, item.representativeOccurrence.status]));
async function calendar(client, startDate, endDate) {
  const { status, body } = await client('GET', `/api/schedules/calendar?startDate=${startDate}&endDate=${endDate}`);
  expect(status).toBe(200);
  return body.schedules;
}
const december = (client) => calendar(client, '2026-12-01', '2026-12-31');
const byTitle = (schedules, title) => schedules.find((item) => item.title === title);
const occurrenceStarts = (schedules, title) => byTitle(schedules, title).occurrences.map((item) => item.startDate);

async function startScenario() {
  const { schedules, ...users } = await seedScenario();
  return {
    users,
    ids: schedules,
    minji: await createClient(server.url, users.minji.id),
    junho: await createClient(server.url, users.junho.id),
  };
}

test('SC-01 가입해서 첫 일정을 등록하고 완료한다 (NFR-04 HTTP만으로)', async () => {
  await signup('junho@example.com', '준호');
  const junhoToken = (await login('junho@example.com')).body.accessToken;
  await callApi(server.url, 'POST', '/api/categories', { token: junhoToken, body: { name: '업무' } });

  expect((await signup('abc', '민지')).status).toBe(400);
  expect((await signup('minji@example.com', '민지')).status).toBe(201);
  expect((await signup('MINJI@example.com', '민지')).status).toBe(409);

  const wrong = await login('minji@example.com', 'wrong-password');
  const unknown = await login('nobody@example.com');
  expect([wrong.status, wrong.body]).toEqual([unknown.status, unknown.body]);

  const session = await login('Minji@Example.com');
  expect(session.status).toBe(200);
  const token = session.body.accessToken;
  const minji = async (method, path, body) => {
    const response = await callApi(server.url, method, path, { token, body });
    return { status: response.status, body: response.body };
  };

  const work = await minji('POST', '/api/categories', { name: '업무' });
  expect(work.status).toBe(201);
  expect((await minji('POST', '/api/categories', { name: ' 업무 ' })).status).toBe(409);

  const dentist = { title: '치과', startDate: '2026-12-18', startTime: '14:00', endDate: '2026-12-18', endTime: '15:00' };
  expect((await minji('POST', '/api/schedules', { ...dentist, endTime: '14:00' })).status).toBe(400);
  expect(await minji('POST', '/api/schedules', dentist)).toMatchObject({ status: 201, body: { category: { name: '기본' } } });
  const meeting = await minji('POST', '/api/schedules', {
    title: '팀 회의', categoryId: work.body.id, startDate: '2026-12-16', startTime: '09:30', endDate: '2026-12-16', endTime: '11:00',
  });
  expect(meeting).toMatchObject({ status: 201, body: { category: { id: work.body.id, name: '업무' } } });

  expect(await titles(minji)).toEqual(['팀 회의', '치과']);
  expect(await statuses(minji)).toEqual({ '팀 회의': 'in_progress', 치과: 'upcoming' });
  expect(await complete(minji, meeting.body.id, 1)).toEqual(NO_CONTENT);
  expect(await statuses(minji)).toEqual({ '팀 회의': 'completed', 치과: 'upcoming' });
  expect((await minji('GET', '/api/categories')).body.myCategories.map((category) => category.name)).toEqual(['기본', '업무']);

  const headers = { Cookie: session.headers.getSetCookie()[0].split(';')[0] };
  expect((await callApi(server.url, 'POST', '/api/auth/refresh', { headers })).status).toBe(200);
  expect((await callApi(server.url, 'POST', '/api/auth/logout', { headers })).status).toBe(204);
  expect(await callApi(server.url, 'POST', '/api/auth/refresh', { headers })).toMatchObject(UNAUTHENTICATED);
  expect(await anonymous('GET', '/api/schedules')).toMatchObject(UNAUTHENTICATED);
  expect(await anonymous('GET', '/api/categories')).toMatchObject(UNAUTHENTICATED);
});

test('SC-02 밀린 일을 정리하고 일정을 고친다', async () => {
  const { users, ids, minji } = await startScenario();
  expect(await titles(minji, 'status=overdue')).toEqual(['보고서 제출']);
  expect(await complete(minji, ids.report, 1)).toEqual(NO_CONTENT);
  expect(await titles(minji, 'status=overdue')).toEqual([]);

  expect((await patch(minji, ids.report, { startDate: '2026-12-16', endDate: '2026-12-16' })).status).toBe(200);
  expect((await statuses(minji))['보고서 제출']).toBe('completed');
  expect(await minji('DELETE', `/api/schedules/${ids.report}/completions/1`)).toEqual(NO_CONTENT);
  expect((await statuses(minji))['보고서 제출']).toBe('in_progress');

  const nextDay = { startDate: '2026-12-17', endDate: '2026-12-17' };
  expect((await patch(minji, ids.teamMeeting, { ...nextDay, endTime: '09:00' })).status).toBe(400);
  expect(occurrenceStarts(await december(minji), '팀 회의')).toEqual(['2026-12-16']);
  expect((await patch(minji, ids.teamMeeting, nextDay)).status).toBe(200);
  expect(occurrenceStarts(await december(minji), '팀 회의')).toEqual(['2026-12-17']);

  await patch(minji, ids.dentist, { categoryId: users.minji.workCategoryId });
  expect(byTitle(await december(minji), '치과').category.name).toBe('업무');
  expect(await minji('DELETE', `/api/schedules/${ids.dentist}`)).toEqual(NO_CONTENT);
  expect(byTitle(await december(minji), '치과')).toBeUndefined();

  expect(await titles(minji)).toEqual(['보고서 제출', '주간 운동', '팀 회의']);
  expect(await statuses(minji)).toEqual({ '보고서 제출': 'in_progress', '주간 운동': 'upcoming', '팀 회의': 'upcoming' });
});

test('SC-03 반복되는 일을 한 번만 등록해 챙긴다', async () => {
  const { ids, minji } = await startScenario();
  const english = {
    title: '영어 수업', startDate: '2026-12-17', startTime: '20:00', endDate: '2026-12-17', endTime: '21:00', recurrence: 'weekly',
  };
  expect((await minji('POST', '/api/schedules', { ...english, recurrenceEndDate: '2026-12-16' })).status).toBe(400);
  const { body: lesson } = await minji('POST', '/api/schedules', { ...english, recurrenceEndDate: '2027-01-07' });
  expect(await occurrenceDates(minji, lesson.id)).toEqual(['2026-12-17', '2026-12-24', '2026-12-31', '2027-01-07']);
  const { body: closing } = await minji('POST', '/api/schedules', {
    title: '월말 정산', startDate: '2027-01-31', startTime: null, endDate: '2027-01-31', endTime: null, recurrence: 'monthly', recurrenceEndDate: null,
  });
  expect(await occurrenceDates(minji, closing.id, 5)).toEqual([
    '2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30', '2027-05-31',
  ]);

  const listed = await list(minji);
  expect(listed.map((item) => item.title)).toEqual(['보고서 제출', '팀 회의', '주간 운동', '영어 수업', '치과', '월말 정산']);
  expect(byTitle(listed, '영어 수업').representativeOccurrence).toMatchObject({ startDate: '2026-12-17', startTime: '20:00' });
  expect(byTitle(listed, '월말 정산').representativeOccurrence.startDate).toBe('2027-01-31');
  expect(occurrenceStarts(await december(minji), '영어 수업')).toEqual(['2026-12-17', '2026-12-24', '2026-12-31']);
  expect(occurrenceStarts(await calendar(minji, '2027-01-01', '2027-01-31'), '영어 수업')).toEqual(['2027-01-07']);

  now = '2026-12-16T20:30';
  const exercise = async () => byTitle(await list(minji), '주간 운동').representativeOccurrence;
  expect(await exercise()).toMatchObject({ occurrenceNo: 3, startDate: '2026-12-16', status: 'overdue' });
  expect(await complete(minji, ids.weeklyExercise, 3)).toEqual(NO_CONTENT);
  expect(await exercise()).toMatchObject({ occurrenceNo: 4, startDate: '2026-12-23', startTime: '19:00', status: 'upcoming' });
  expect(byTitle(await december(minji), '주간 운동').occurrences.map((item) => item.status)).toEqual([
    'completed', 'completed', 'completed', 'upcoming', 'upcoming',
  ]);

  for (const no of [1, 2, 3, 4]) await complete(minji, lesson.id, no);
  expect(byTitle(await list(minji), '영어 수업').representativeOccurrence).toMatchObject({
    occurrenceNo: 4, startDate: '2027-01-07', status: 'completed',
  });
});

test('SC-07 공유를 요청해 열람하고 스스로 끝낸다', async () => {
  const { users, ids, minji, junho } = await startScenario();
  const before = await titles(junho);
  const message = '가 '.repeat(99) + '나나'; // 공백을 포함해 200자
  const request = await minji('POST', '/api/share-requests', { ownerEmail: 'junho@example.com', message });
  expect(request).toMatchObject({ status: 201, body: { status: 'pending' } });
  const received = await junho('GET', '/api/share-requests?direction=received');
  expect(received.body.shareRequests).toMatchObject([{ id: request.body.id, requester: { name: '민지' }, message }]);

  const approve = (client, categoryId) =>
    client('POST', `/api/share-requests/${request.body.id}/approve`, { categoryIds: [categoryId] });
  expect(await approve(minji, users.junho.workCategoryId)).toEqual(NOT_FOUND);
  expect(await approve(junho, users.minji.workCategoryId)).toEqual(NOT_FOUND);
  expect(await approve(junho, users.junho.workCategoryId)).toEqual(NO_CONTENT);
  expect((await approve(junho, users.junho.defaultCategoryId)).status).toBe(409);

  const sentStatus = async () =>
    (await minji('GET', '/api/share-requests?direction=sent')).body.shareRequests.map((item) => item.status);
  expect(await sentStatus()).toEqual(['approved']);
  const listed = await list(minji);
  expect(listed.map((item) => [item.title, item.ownerName])).toEqual([
    ['보고서 제출', null], ['팀 회의', null], ['주간 운동', null], ['고객사 방문', '준호'], ['치과', null], ['출장', '준호'],
  ]);
  const month = await december(minji);
  expect(occurrenceStarts(month, '고객사 방문')).toEqual(['2026-12-17']);
  expect(byTitle(month, '출장').occurrences).toMatchObject([{ startDate: '2026-12-21', endDate: '2026-12-23' }]);

  const visitPath = `/api/schedules/${ids.clientVisit}`;
  const visit = await minji('GET', visitPath);
  expect(visit).toMatchObject({
    status: 200,
    body: { isOwner: false, startDate: '2026-12-17', startTime: '10:00', endTime: '12:00', occurrence: { status: 'upcoming' } },
  });
  expect(await patch(minji, ids.clientVisit, { title: '바꾼 제목' })).toEqual(NOT_FOUND);
  expect(await minji('DELETE', visitPath)).toEqual(NOT_FOUND);
  expect(await complete(minji, ids.clientVisit, 1)).toEqual(NOT_FOUND);
  const move = { occurrenceNo: 1, startDate: '2026-12-18', startTime: '10:00' };
  expect(await minji('POST', `${visitPath}/move`, move)).toEqual(NOT_FOUND);
  expect(await minji('GET', visitPath)).toEqual(visit);

  const { asViewer } = (await minji('GET', '/api/shares')).body;
  expect(asViewer).toMatchObject([{ owner: { name: '준호' }, category: { name: '업무' }, status: 'active' }]);
  expect(await minji('POST', `/api/shares/${asViewer[0].id}/cancel`)).toEqual(NO_CONTENT);
  expect(await titles(minji)).toEqual(['보고서 제출', '팀 회의', '주간 운동', '치과']);
  expect((await minji('GET', '/api/shares')).body.asViewer).toMatchObject([{ status: 'cancelled' }]);
  expect(await sentStatus()).toEqual(['approved']);
  expect(await titles(junho)).toEqual(before);
});

test('SC-08 소유자가 공유를 중단하고 새 요청을 거절한다', async () => {
  const { users, minji, junho } = await startScenario();
  await seedShare(users.minji.id, users.junho.id, [users.junho.defaultCategoryId, users.junho.workCategoryId]);
  const sharesOf = async () =>
    (await junho('GET', '/api/shares')).body.asOwner.map((share) => [share.viewer.name, share.category.name, share.status]);
  expect(await sharesOf()).toEqual([['민지', '업무', 'active'], ['민지', '기본', 'active']]);
  expect(await titles(minji)).toContain('병원 진료');

  const { asOwner } = (await junho('GET', '/api/shares')).body;
  expect(await junho('POST', `/api/shares/${asOwner[1].id}/stop`)).toEqual(NO_CONTENT);
  const ended = [['민지', '업무', 'active'], ['민지', '기본', 'stopped']];
  expect(await sharesOf()).toEqual(ended);
  const visible = ['보고서 제출', '팀 회의', '주간 운동', '고객사 방문', '치과', '출장'];
  expect(await titles(minji)).toEqual(visible);

  const request = await minji('POST', '/api/share-requests', { ownerEmail: 'junho@example.com', message: MESSAGE });
  expect(request).toMatchObject({ status: 201, body: { status: 'pending' } });
  const { myCategories } = (await junho('GET', '/api/categories')).body;
  expect(myCategories.map((category) => [category.name, category.sharedWith.map((user) => user.name)])).toEqual([
    ['기본', []], ['업무', ['민지']],
  ]);
  expect(await junho('POST', `/api/share-requests/${request.body.id}/reject`)).toEqual(NO_CONTENT);

  const sent = (await minji('GET', '/api/share-requests?direction=sent')).body.shareRequests;
  expect(sent.map((item) => item.status)).toEqual(['rejected', 'approved']);
  expect(await sharesOf()).toEqual(ended);
  expect(await titles(minji)).toEqual(visible);
  expect(await titles(junho)).toEqual(['고객사 방문', '병원 진료', '출장']);
});

test('SC-09 공유 중인 카테고리에 일정을 추가하고 옮긴다', async () => {
  const { users, ids, minji, junho } = await startScenario();
  await seedShare(users.minji.id, users.junho.id, [users.junho.workCategoryId]);
  const { myCategories } = (await junho('GET', '/api/categories')).body;
  expect(myCategories.find((category) => category.name === '업무').sharedWith).toEqual([{ id: users.minji.id, name: '민지' }]);

  const seen = () => titles(minji, `userId=${users.junho.id}`);
  const review = { title: '계약 검토', startDate: '2026-12-18', startTime: '10:00', endDate: '2026-12-18', endTime: '11:00' };
  const { body: created } = await junho('POST', '/api/schedules', { ...review, categoryId: users.junho.workCategoryId });
  await junho('POST', '/api/schedules', { ...review, title: '개인 약속' }); // '기본'에 저장되어 보이지 않는다
  expect(await seen()).toEqual(['고객사 방문', '계약 검토', '출장']);

  expect((await patch(junho, ids.hospital, { categoryId: users.junho.workCategoryId })).status).toBe(200);
  expect(await seen()).toEqual(['고객사 방문', '병원 진료', '계약 검토', '출장']);
  expect((await patch(junho, ids.clientVisit, { categoryId: users.junho.defaultCategoryId })).status).toBe(200);
  expect(await seen()).toEqual(['병원 진료', '계약 검토', '출장']);
  expect(await titles(junho)).toContain('고객사 방문');
  expect(await junho('DELETE', `/api/schedules/${created.id}`)).toEqual(NO_CONTENT);
  expect(await titles(junho)).not.toContain('계약 검토');
  expect(await seen()).toEqual(['병원 진료', '출장']);
});

describe('모든 라우트의 로그인과 권한', () => {
  const MOVE = { occurrenceNo: 1, startDate: '2026-12-18', startTime: '14:00' };
  const DATES = 'startDate=2026-12-01&endDate=2026-12-31';
  // 주소의 이름은 실행할 때 ID로 바꾼다
  const COLLECTION_ROUTES = [
    ['GET', '/api/auth/me'],
    ['GET', '/api/categories'],
    ['POST', '/api/categories', { name: '운동' }],
    ['GET', '/api/schedules'],
    ['POST', '/api/schedules', { title: '새 일정', startDate: '2026-12-18', endDate: '2026-12-18' }],
    ['GET', `/api/schedules/calendar?${DATES}`],
    ['GET', '/api/share-requests?direction=sent'],
    ['POST', '/api/share-requests', { ownerEmail: 'junho@example.com', message: MESSAGE }],
    ['GET', '/api/shares'],
  ];
  const ID_ROUTES = [
    ['GET', '/api/schedules/:schedule'],
    ['PATCH', '/api/schedules/:schedule', { title: '바꾼 제목' }],
    ['DELETE', '/api/schedules/:schedule'],
    ['POST', '/api/schedules/:schedule/move', MOVE],
    ['PUT', '/api/schedules/:schedule/completions/1'],
    ['DELETE', '/api/schedules/:schedule/completions/1'],
    ['POST', '/api/share-requests/:request/approve', { categoryIds: [':category'] }],
    ['POST', '/api/share-requests/:request/reject'],
    ['POST', '/api/shares/:share/cancel'],
    ['POST', '/api/shares/:share/stop'],
  ];

  let targets;
  let stranger;
  beforeEach(async () => {
    const { users, ids, minji } = await startScenario();
    const { shareIds } = await seedShare(users.minji.id, users.junho.id, [users.junho.workCategoryId]);
    const request = await minji('POST', '/api/share-requests', { ownerEmail: 'junho@example.com', message: MESSAGE });
    await complete(minji, ids.dentist, 1);
    stranger = await createClient(server.url, (await signup('sujin@example.com', '수진')).body.id);
    // 승인할 카테고리는 부르는 사람의 것이라 거부되는 이유가 요청의 권한뿐이다
    const category = (await stranger('GET', '/api/categories')).body.myCategories[0].id;
    targets = { schedule: ids.dentist, request: request.body.id, share: shareIds[0], category };
  });
  const fillPath = (path) => path.replace(/:(\w+)/, (_match, name) => targets[name]);
  const fillBody = (body) => (body?.categoryIds ? { categoryIds: [targets.category] } : body);

  test.each([...COLLECTION_ROUTES, ...ID_ROUTES])('FR-02 토큰 없는 %s %s는 401이다', async (method, path, body) => {
    const before = await readTables();
    expect(await anonymous(method, fillPath(path), fillBody(body))).toMatchObject(UNAUTHENTICATED);
    expect(await readTables()).toEqual(before);
  });

  test.each(ID_ROUTES)('NFR-02 남의 ID로 부른 %s %s는 404이고 DB가 그대로이다', async (method, path, body) => {
    const before = await readTables();
    expect(await stranger(method, fillPath(path), fillBody(body))).toEqual(NOT_FOUND);
    expect(await readTables()).toEqual(before);
  });

  test('NFR-02 남의 일정이 목록과 캘린더에 없고, 남의 ID로 필터링해도 없다', async () => {
    const { categories } = await readTables();
    const others = categories.filter((row) => row.id !== targets.category);
    const filter = others.map((row) => `userId=${row.owner_id}&categoryId=${row.id}`).join('&');
    for (const path of ['/api/schedules?', `/api/schedules/calendar?${DATES}&`]) {
      expect(await stranger('GET', path)).toEqual({ status: 200, body: { schedules: [] } });
      expect(await stranger('GET', path + filter)).toEqual({ status: 200, body: { schedules: [] } });
    }
  });
});
