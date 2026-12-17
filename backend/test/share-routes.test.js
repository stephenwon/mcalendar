import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';
import {
  conflict, createClient, invalid, NO_CONTENT, NOT_FOUND, readEvents, readTables, resetDatabase, seedScenario, seedShare,
  startServer,
} from './setup.js';

const ALREADY_PROCESSED = conflict('SHARE_REQUEST_ALREADY_PROCESSED', '이미 처리된 요청입니다.');
const ALREADY_SHARED = conflict('CATEGORY_ALREADY_SHARED', '이미 공유 중인 카테고리가 있습니다.');
const ALREADY_ENDED = conflict('SHARE_ALREADY_ENDED', '이미 끝난 공유입니다.');

let server;
let users;
let clients; // 민지(요청자, 열람자), 준호(소유자), 관계없는 사용자
let minji;
let junho;

beforeAll(async () => {
  server = await startServer(createApp({ now: () => '2026-12-16T10:00' }));
});
afterAll(() => server.close());

beforeEach(async () => {
  await resetDatabase();
  users = await seedScenario();
  const { rows } = await pool.query(
    `INSERT INTO users (email, password_hash, name) VALUES ('sujin@example.com', 'unused', '수진') RETURNING id`,
  );
  minji = await createClient(server.url, users.minji.id);
  junho = await createClient(server.url, users.junho.id);
  clients = { minji, junho, stranger: await createClient(server.url, rows[0].id) };
  vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

const send = (client, body) =>
  client('POST', '/api/share-requests', { ownerEmail: users.junho.email, message: '업무 일정을 보고 싶습니다.', ...body });
const sendId = async () => (await send(minji)).body.id;
const approve = (client, id, categoryIds) => client('POST', `/api/share-requests/${id}/approve`, { categoryIds });
const reject = (client, id) => client('POST', `/api/share-requests/${id}/reject`);
const end = (client, action, id) => client('POST', `/api/shares/${id}/${action}`);
const titles = async (client) => (await client('GET', '/api/schedules')).body.schedules.map((item) => item.title);

const shareRequest = (id, status, message = '업무 일정을 보고 싶습니다.') => ({
  id,
  requester: { id: users.minji.id, email: users.minji.email, name: '민지' },
  owner: { id: users.junho.id, email: users.junho.email, name: '준호' },
  message,
  status,
});

async function expectRejected(call, expected) {
  const before = await readTables();
  expect(await call()).toEqual(expected);
  expect(await readTables()).toEqual(before);
}

describe('공유 요청', () => {
  test('FR-09 이메일을 정리해 상대를 찾고, 이모지를 포함한 200자의 이유로 대기 요청이 생긴다', async () => {
    const message = ` ${'가 😀'.repeat(66)} `; // 공백을 포함해 200자
    const response = await send(minji, { ownerEmail: ' Junho@Example.COM ', message });
    expect(response).toEqual({ status: 201, body: shareRequest(response.body.id, 'pending', message) });
    expect((await readTables()).shareRequests).toHaveLength(1);
  });

  const SELF = { ownerEmail: '자신에게는 요청할 수 없습니다.' };
  const UNKNOWN = '가입되지 않은 이메일입니다.';
  test.each([
    ['BR-11 201자', { message: '😀'.repeat(201) }, invalid({ message: '요청 이유는 200자 이내여야 합니다.' })],
    ['BR-11 공백뿐인 이유', { message: '  ' }, invalid({ message: '요청 이유를 입력하세요.' })],
    ['FR-09 빈 이메일', { ownerEmail: '' }, invalid({ ownerEmail: '이메일을 입력하세요.' })],
    ['BR-12 자신의 이메일', { ownerEmail: 'Minji@example.com' }, invalid(SELF)],
    [
      'FR-09 가입되지 않은 이메일',
      { ownerEmail: 'nobody@example.com' },
      { status: 404, body: { error: { code: 'USER_NOT_FOUND', message: UNKNOWN, fields: { ownerEmail: UNKNOWN } } } },
    ],
  ])('%s: 요청이 생기지 않고 이유가 있다', async (_name, body, expected) => {
    await expectRejected(() => send(minji, body), expected);
    expect(readEvents()).toEqual([]);
  });

  test('BR-12 대기 중인 상대에게는 다시 요청할 수 없다', async () => {
    await send(minji);
    const message = '이미 요청이 대기 중인 상대입니다.';
    await expectRejected(
      () => send(minji),
      conflict('SHARE_REQUEST_ALREADY_PENDING', message, { fields: { ownerEmail: message } }),
    );
  });

  test('A-13 거절된 뒤에 다시 요청할 수 있고, 양쪽에서 최신 순으로 보인다', async () => {
    const first = await sendId();
    expect(await reject(junho, first)).toEqual(NO_CONTENT);
    const second = await sendId();
    const expected = { status: 200, body: { shareRequests: [shareRequest(second, 'pending'), shareRequest(first, 'rejected')] } };
    expect(await minji('GET', '/api/share-requests?direction=sent')).toEqual(expected);
    expect(await junho('GET', '/api/share-requests?direction=received')).toEqual(expected);
  });

  test('NFR-02 받은 요청과 보낸 요청이 섞이지 않고 다른 사용자에게 보이지 않는다', async () => {
    await sendId();
    const empty = { status: 200, body: { shareRequests: [] } };
    expect(await minji('GET', '/api/share-requests?direction=received')).toEqual(empty);
    expect(await junho('GET', '/api/share-requests?direction=sent')).toEqual(empty);
    for (const direction of ['received', 'sent']) {
      expect(await clients.stranger('GET', `/api/share-requests?direction=${direction}`)).toEqual(empty);
    }
  });

  test.each(['', '?direction=all'])('FR-09 direction이 없거나 틀리면 400이다: "%s"', async (query) => {
    expect(await minji('GET', `/api/share-requests${query}`)).toEqual(
      invalid({ direction: 'direction은 received 또는 sent여야 합니다.' }),
    );
  });
});

describe('승인과 거절', () => {
  test('FR-10 승인하면 선택한 카테고리마다 공유가 생기고 요청이 승인 상태가 된다', async () => {
    const id = await sendId();
    const categoryIds = [users.junho.defaultCategoryId, users.junho.workCategoryId];
    expect(await approve(junho, id, categoryIds)).toEqual(NO_CONTENT);
    const { shareRequests, shares } = await readTables();
    expect(shareRequests.map((row) => row.status)).toEqual(['approved']);
    expect(shares.map(({ share_request_id: requestId, category_id: categoryId, status }) => [requestId, categoryId, status])).toEqual(
      categoryIds.map((categoryId) => [id, categoryId, 'active']),
    );
    expect(await titles(minji)).toContain('병원 진료');
  });

  test('FR-10 거절하면 요청이 거절 상태가 되고 공유가 없다', async () => {
    const id = await sendId();
    expect(await reject(junho, id)).toEqual(NO_CONTENT);
    const { shareRequests, shares } = await readTables();
    expect(shareRequests.map((row) => row.status)).toEqual(['rejected']);
    expect(shares).toEqual([]);
  });

  test.each([
    ['고르지 않음', () => [], invalid({ categoryIds: '카테고리를 1개 이상 선택하세요.' })],
    ['보내지 않음', () => undefined, invalid({ categoryIds: '카테고리를 1개 이상 선택하세요.' })],
    [
      '같은 카테고리를 두 번 고름',
      ({ junho: { workCategoryId } }) => [workCategoryId, workCategoryId],
      invalid({ categoryIds: '카테고리를 다시 선택하세요.' }),
    ],
    ['요청자의 카테고리', (seeded) => [seeded.minji.workCategoryId], NOT_FOUND],
    [
      '하나만 남의 카테고리',
      (seeded) => [seeded.junho.defaultCategoryId, seeded.minji.workCategoryId],
      NOT_FOUND,
    ],
    ['없는 카테고리', () => [999], NOT_FOUND],
    ['이미 공유 중인 카테고리', (seeded) => [seeded.junho.workCategoryId], ALREADY_SHARED],
    [
      '하나만 이미 공유 중인 카테고리',
      (seeded) => [seeded.junho.defaultCategoryId, seeded.junho.workCategoryId],
      ALREADY_SHARED,
    ],
  ])('BR-13 승인을 거부하고 요청이 대기 상태 그대로이다: %s', async (_name, getIds, expected) => {
    await seedShare(users.minji.id, users.junho.id, [users.junho.workCategoryId]);
    const id = await sendId();
    console.log.mockClear();
    await expectRejected(() => approve(junho, id, getIds(users)), expected);
    expect(readEvents()).toEqual([]);
    expect(await reject(junho, id)).toEqual(NO_CONTENT); // 여전히 대기 상태이다
  });

  test.each(['minji', 'stranger'])('NFR-02 요청받은 사용자가 아니면(%s) 승인과 거절이 404이다', async (name) => {
    const id = await sendId();
    for (const categoryId of [users.junho.workCategoryId, users.minji.workCategoryId]) {
      await expectRejected(() => approve(clients[name], id, [categoryId]), NOT_FOUND);
    }
    await expectRejected(() => reject(clients[name], id), NOT_FOUND);
  });

  test('원칙 2.4 없는 요청의 승인과 거절은 404이다', async () => {
    for (const id of ['999', 'abc']) {
      await expectRejected(() => approve(junho, id, [users.junho.workCategoryId]), NOT_FOUND);
      await expectRejected(() => reject(junho, id), NOT_FOUND);
    }
  });

  test.each(['승인', '거절'])('FR-10 %s한 요청을 다시 처리하면 409이다', async (action) => {
    const id = await sendId();
    const first = action === '승인' ? approve(junho, id, [users.junho.workCategoryId]) : reject(junho, id);
    expect(await first).toEqual(NO_CONTENT);
    await expectRejected(() => approve(junho, id, [users.junho.defaultCategoryId]), ALREADY_PROCESSED);
    await expectRejected(() => reject(junho, id), ALREADY_PROCESSED);
  });

  test('FR-10 승인과 거절을 동시에 보내면 하나만 성공하고, 거절됐으면 공유가 없다', async () => {
    for (let round = 0; round < 20; round += 1) {
      await pool.query(`UPDATE shares SET status = 'stopped'`); // 앞 회차의 공유가 승인을 막지 않게 한다
      const id = await sendId();
      const actions = [() => approve(junho, id, [users.junho.workCategoryId]), () => reject(junho, id)];
      if (round % 2 === 1) actions.reverse();
      const responses = await Promise.all(actions.map((action) => action()));
      expect(responses).toEqual(expect.arrayContaining([NO_CONTENT, ALREADY_PROCESSED]));

      const approved = responses[round % 2].status === 204;
      const { shareRequests, shares } = await readTables();
      expect(shareRequests.find((row) => row.id === id).status).toBe(approved ? 'approved' : 'rejected');
      expect(shares.filter((row) => row.share_request_id === id)).toHaveLength(approved ? 1 : 0);
    }
  });

  test('FR-10 같은 요청을 동시에 두 번 승인해도 공유는 한 번만 생긴다', async () => {
    const id = await sendId();
    const responses = await Promise.all([1, 2].map(() => approve(junho, id, [users.junho.workCategoryId])));
    expect(responses).toEqual(expect.arrayContaining([NO_CONTENT, ALREADY_PROCESSED]));
    expect((await readTables()).shares).toHaveLength(1);
  });
});

describe('공유 현황, 취소, 중단', () => {
  let defaultShareId;
  let workShareId;
  beforeEach(async () => {
    const { shareIds } = await seedShare(users.minji.id, users.junho.id, [
      users.junho.defaultCategoryId,
      users.junho.workCategoryId,
    ]);
    [defaultShareId, workShareId] = shareIds;
  });

  test('FR-12 공유 중인 것과 공유받는 것이 나뉘고 끝난 공유도 최신 순으로 나온다', async () => {
    expect(await end(junho, 'stop', defaultShareId)).toEqual(NO_CONTENT);
    const work = { id: workShareId, category: { id: users.junho.workCategoryId, name: '업무' }, status: 'active' };
    const base = { id: defaultShareId, category: { id: users.junho.defaultCategoryId, name: '기본' }, status: 'stopped' };
    const viewer = { id: users.minji.id, name: '민지' };
    const owner = { id: users.junho.id, name: '준호' };
    expect(await junho('GET', '/api/shares')).toEqual({
      status: 200,
      body: { asOwner: [{ ...work, viewer }, { ...base, viewer }], asViewer: [] },
    });
    expect(await minji('GET', '/api/shares')).toEqual({
      status: 200,
      body: { asOwner: [], asViewer: [{ ...work, owner }, { ...base, owner }] },
    });
    expect(await clients.stranger('GET', '/api/shares')).toEqual({ status: 200, body: { asOwner: [], asViewer: [] } });
  });

  test.each([
    ['minji', '열람자', 'cancel', 'cancelled'],
    ['junho', '소유자', 'stop', 'stopped'],
  ])('FR-12 %s(%s)의 %s는 그 공유만 끝내고 다음 조회부터 일정이 보이지 않는다', async (name, _role, action, status) => {
    const before = await readTables();
    expect(await end(clients[name], action, workShareId)).toEqual(NO_CONTENT);
    expect(await readTables()).toEqual({
      ...before,
      shares: before.shares.map((row) => (row.id === workShareId ? { ...row, status } : row)),
    });
    const visible = await titles(minji);
    expect(visible).toContain('병원 진료');
    expect(visible).not.toContain('고객사 방문');
    expect(visible).not.toContain('출장');
    expect(await titles(junho)).toEqual(['고객사 방문', '병원 진료', '출장']);
  });

  test.each([
    ['junho', 'cancel'],
    ['minji', 'stop'],
    ['stranger', 'cancel'],
    ['stranger', 'stop'],
  ])('BR-16 %s의 %s은(는) 404이고 공유가 그대로이다', async (name, action) => {
    await expectRejected(() => end(clients[name], action, workShareId), NOT_FOUND);
  });

  test('원칙 2.4 없는 공유를 끝내면 404이다', async () => {
    for (const id of ['999', 'abc']) {
      await expectRejected(() => end(minji, 'cancel', id), NOT_FOUND);
      await expectRejected(() => end(junho, 'stop', id), NOT_FOUND);
    }
  });

  test.each([
    ['minji', 'cancel'],
    ['junho', 'stop'],
  ])('도메인 4.3 %s의 %s로 끝난 공유를 다시 끝내면 409이다', async (name, action) => {
    expect(await end(clients[name], action, workShareId)).toEqual(NO_CONTENT);
    await expectRejected(() => end(minji, 'cancel', workShareId), ALREADY_ENDED);
    await expectRejected(() => end(junho, 'stop', workShareId), ALREADY_ENDED);
  });

  test('원칙 2.5 취소와 중단을 동시에 보내면 하나만 성공한다', async () => {
    const responses = await Promise.all([end(minji, 'cancel', workShareId), end(junho, 'stop', workShareId)]);
    expect(responses).toEqual(expect.arrayContaining([NO_CONTENT, ALREADY_ENDED]));
    const share = (await readTables()).shares.find((row) => row.id === workShareId);
    expect(share.status).toBe(responses[0].status === 204 ? 'cancelled' : 'stopped');
  });

  test('A-16 공유가 끝난 카테고리를 새 요청으로 다시 승인할 수 있다', async () => {
    await end(junho, 'stop', defaultShareId);
    expect(await titles(minji)).not.toContain('병원 진료');
    expect(await approve(junho, await sendId(), [users.junho.defaultCategoryId])).toEqual(NO_CONTENT);
    expect(await titles(minji)).toContain('병원 진료');
    const { shares } = await readTables();
    expect(shares.map((row) => row.status)).toEqual(['stopped', 'active', 'active']);
  });
});

test('원칙 5.16 상태가 바뀔 때마다 이벤트를 남기고 요청 이유와 이메일은 남기지 않는다', async () => {
  const requesterId = users.minji.id;
  const ownerId = users.junho.id;
  const categoryIds = [users.junho.defaultCategoryId, users.junho.workCategoryId];
  const rejectedId = (await send(minji, { message: 'message-marker' })).body.id;
  await reject(junho, rejectedId);
  const approvedId = (await send(minji, { message: 'message-marker' })).body.id;
  await approve(junho, approvedId, categoryIds);
  const [first, second] = (await readTables()).shares.map((row) => row.id);
  await end(minji, 'cancel', first);
  await end(junho, 'stop', second);

  const requested = { event: 'share_requested', userId: requesterId, ownerId, status: 'pending' };
  expect(readEvents()).toEqual([
    { ...requested, shareRequestId: rejectedId },
    { event: 'share_request_rejected', userId: ownerId, shareRequestId: rejectedId, status: 'rejected' },
    { ...requested, shareRequestId: approvedId },
    {
      event: 'share_request_approved', userId: ownerId, shareRequestId: approvedId, requesterId, categoryIds, status: 'approved',
    },
    { event: 'share_cancelled', userId: requesterId, shareId: first, status: 'cancelled' },
    { event: 'share_stopped', userId: ownerId, shareId: second, status: 'stopped' },
  ]);
  const logs = JSON.stringify(console.log.mock.calls);
  for (const secret of ['message-marker', 'example.com', '민지', '준호', '업무']) expect(logs).not.toContain(secret);
});
