import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';
import { callApi, readEvents, startServer } from './setup.js';

const UNHEALTHY = { status: 503, body: { status: 'error', checks: { database: { status: 'error', latencyMs: null } } } };
let server;

beforeAll(async () => {
  server = await startServer(createApp());
});
afterAll(() => server.close());

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

test('원칙 3.5 토큰 없이 DB의 정상 상태를 확인한다', async () => {
  expect(await callApi(server.url, 'GET', '/health')).toMatchObject({
    status: 200,
    body: { status: 'ok', checks: { database: { status: 'ok', latencyMs: expect.any(Number) } } },
  });
  expect(readEvents()).toEqual([]);
});

test('원칙 3.5 지연시간은 쿼리 왕복만 재고 커넥션을 기다린 시간은 뺀다', async () => {
  const client = {
    query: () => new Promise((resolve) => { setTimeout(resolve, 100); }),
    release: vi.fn(),
  };
  vi.spyOn(pool, 'connect').mockImplementation(
    () => new Promise((resolve) => { setTimeout(() => resolve(client), 1000); }),
  );
  const { latencyMs } = (await callApi(server.url, 'GET', '/health')).body.checks.database;
  expect(latencyMs).toBeGreaterThan(90);
  expect(latencyMs).toBeLessThan(1000);
  expect(client.release).toHaveBeenCalledOnce();
});

test('원칙 3.5 DB에 접속하지 못하면 503이고 접속 정보를 드러내지 않는다', async () => {
  const error = Object.assign(new Error('connect ECONNREFUSED secret-host:5432'), { code: 'ECONNREFUSED' });
  vi.spyOn(pool, 'connect').mockRejectedValue(error);
  const { status, body } = await callApi(server.url, 'GET', '/health');
  expect({ status, body }).toEqual(UNHEALTHY);
  expect(readEvents()).toEqual([{ event: 'health_check_failed', dependency: 'database', code: 'ECONNREFUSED' }]);
  expect(JSON.stringify(console.log.mock.calls)).not.toContain('secret-host');
});

test('원칙 3.5 DB가 응답하지 않으면 3초 뒤 503이다', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const connect = vi.spyOn(pool, 'connect').mockReturnValue(new Promise(() => {}));
  const response = callApi(server.url, 'GET', '/health');
  while (connect.mock.calls.length === 0) await new Promise(setImmediate);
  await vi.advanceTimersByTimeAsync(3000);
  const { status, body } = await response;
  expect({ status, body }).toEqual(UNHEALTHY);
  expect(readEvents()).toEqual([{ event: 'health_check_failed', dependency: 'database', code: 'TIMEOUT' }]);
});
