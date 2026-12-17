import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';
import { assertOwnedCategories } from '../src/services/category-service.js';
import {
  conflict, createClient, invalid, readEvents, readTables, resetDatabase, seedScenario, seedShare, startServer,
} from './setup.js';

let server;
let users;
let minji;
let junho;

beforeAll(async () => {
  server = await startServer(createApp({ now: () => '2026-12-16T10:00' }));
});
afterAll(() => server.close());

beforeEach(async () => {
  await resetDatabase();
  users = await seedScenario();
  minji = await createClient(server.url, users.minji.id);
  junho = await createClient(server.url, users.junho.id);
  vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

const list = async (client) => (await client('GET', '/api/categories')).body;
const add = (client, name) => client('POST', '/api/categories', { name });

describe('추가', () => {
  test('FR-03 앞뒤 공백을 지워 추가하고 조회에 나온다', async () => {
    const response = await add(minji, ' 운동 ');
    const created = { id: expect.any(Number), name: '운동', isDefault: false, sharedWith: [] };
    expect(response).toEqual({ status: 201, body: created });
    expect((await list(minji)).myCategories.at(-1)).toEqual(created);
    expect(readEvents()).toEqual([
      { event: 'category_created', userId: users.minji.id, categoryId: response.body.id },
    ]);
  });

  test.each(['업무', ' 업무 ', '기본'])('FR-03 이미 있는 이름 "%s"은 409이다', async (name) => {
    const before = await readTables();
    const message = '이미 있는 카테고리 이름입니다.';
    expect(await add(minji, name)).toEqual(conflict('CATEGORY_NAME_DUPLICATED', message, { fields: { name: message } }));
    expect(await readTables()).toEqual(before);
    expect(readEvents()).toEqual([]);
  });

  test('FR-03 다른 사용자와 같은 이름은 추가된다', async () => {
    expect((await add(junho, '운동')).status).toBe(201);
    expect((await add(minji, '운동')).status).toBe(201);
  });

  test.each([
    ['공백뿐인 이름', ' ', '카테고리 이름을 입력하세요.'],
    ['없는 이름', undefined, '카테고리 이름을 입력하세요.'],
    ['21자 이름', '가'.repeat(21), '카테고리 이름은 20자 이내여야 합니다.'],
  ])('W-04 %s은 400이다', async (_name, name, message) => {
    const before = await readTables();
    expect(await add(minji, name)).toEqual(invalid({ name: message }));
    expect(await readTables()).toEqual(before);
  });

  test('원칙 5.14 이모지 20자는 추가된다', async () => {
    expect((await add(minji, '😀'.repeat(20))).status).toBe(201);
  });
});

describe('조회', () => {
  const mine = (user, sharedWith = []) => [
    { id: user.defaultCategoryId, name: '기본', isDefault: true, sharedWith: [] },
    { id: user.workCategoryId, name: '업무', isDefault: false, sharedWith },
  ];

  test('D-06 공유 중인 내 카테고리에 상대 이름이, 공유받은 카테고리에 소유자가 나온다', async () => {
    await seedShare(users.minji.id, users.junho.id, [users.junho.workCategoryId]);
    expect(await list(minji)).toEqual({
      myCategories: mine(users.minji),
      sharedCategories: [{ id: users.junho.workCategoryId, name: '업무', owner: { id: users.junho.id, name: '준호' } }],
    });
    expect(await list(junho)).toEqual({
      myCategories: mine(users.junho, [{ id: users.minji.id, name: '민지' }]),
      sharedCategories: [],
    });
  });

  test.each(['cancelled', 'stopped'])('D-06 끝난 공유(%s)는 양쪽 모두에 나오지 않는다', async (status) => {
    await seedShare(users.minji.id, users.junho.id, [users.junho.workCategoryId]);
    await pool.query('UPDATE shares SET status = $1', [status]);
    expect(await list(minji)).toEqual({ myCategories: mine(users.minji), sharedCategories: [] });
    expect(await list(junho)).toEqual({ myCategories: mine(users.junho), sharedCategories: [] });
  });

  test.each(['pending', 'rejected'])('NFR-02 승인되지 않은 요청(%s)으로는 남의 카테고리가 나오지 않는다', async (status) => {
    await pool.query(
      `INSERT INTO share_requests (requester_id, owner_id, message, status) VALUES ($1, $2, '요청', $3)`,
      [users.minji.id, users.junho.id, status],
    );
    expect(await list(minji)).toEqual({ myCategories: mine(users.minji), sharedCategories: [] });
  });
});

describe('assertOwnedCategories', () => {
  beforeEach(() => seedShare(users.minji.id, users.junho.id, [users.junho.workCategoryId]));

  test('원칙 2.4 모두 내 카테고리이면 통과한다', async () => {
    const ids = [users.minji.defaultCategoryId, users.minji.workCategoryId];
    await expect(assertOwnedCategories(pool, users.minji.id, ids)).resolves.toBeUndefined();
  });

  test.each([
    ['남의 카테고리', () => [users.junho.defaultCategoryId]],
    ['공유받은 카테고리', () => [users.junho.workCategoryId]],
    ['없는 카테고리', () => [999]],
    ['하나만 남의 것인 여러 카테고리', () => [users.minji.defaultCategoryId, users.junho.defaultCategoryId]],
  ])('원칙 2.4 %s를 404로 거부한다', async (_name, getIds) => {
    await expect(assertOwnedCategories(pool, users.minji.id, getIds())).rejects.toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
    });
  });
});
