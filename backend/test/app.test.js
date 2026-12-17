import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { config } from '../src/config.js';
import { callApi, createClient, NOT_FOUND, startServer, UNAUTHENTICATED } from './setup.js';

const OTHER_ORIGIN = 'https://other.example.com';
let server;

beforeAll(async () => {
  server = await startServer(createApp({ now: () => '2026-12-16T10:00' }));
});
afterAll(() => server.close());

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

const postJson = (body) =>
  fetch(`${server.url}/unknown`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });

describe('CORS', () => {
  test('원칙 5.3 CORS_ORIGIN의 요청에만 허용 헤더가 붙는다', async () => {
    const allowed = await fetch(`${server.url}/unknown`, { headers: { Origin: config.corsOrigin } });
    expect(allowed.headers.get('access-control-allow-origin')).toBe(config.corsOrigin);
    expect(allowed.headers.get('access-control-allow-credentials')).toBe('true');

    const other = await fetch(`${server.url}/unknown`, { headers: { Origin: OTHER_ORIGIN } });
    expect(other.headers.get('access-control-allow-origin')).toBeNull();

    const none = await fetch(`${server.url}/unknown`);
    expect(none.headers.get('access-control-allow-origin')).toBeNull();
  });

  test('원칙 5.9 사전 요청이 통과한다', async () => {
    const preflight = (origin) =>
      fetch(`${server.url}/api/schedules/1`, {
        method: 'OPTIONS',
        headers: {
          Origin: origin,
          'Access-Control-Request-Method': 'PATCH',
          'Access-Control-Request-Headers': 'authorization,content-type',
        },
      });

    const allowed = await preflight(config.corsOrigin);
    expect(allowed.status).toBe(204);
    expect(allowed.headers.get('access-control-allow-origin')).toBe(config.corsOrigin);
    expect(allowed.headers.get('access-control-allow-methods')).toContain('PATCH');
    expect(allowed.headers.get('access-control-allow-headers')).toContain('authorization');

    const other = await preflight(OTHER_ORIGIN);
    expect(other.headers.get('access-control-allow-origin')).toBeNull();
  });
});

describe('공통 응답', () => {
  test('원칙 3.5 없는 주소는 404이다', async () => {
    const response = await fetch(`${server.url}/unknown`);
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: { code: 'NOT_FOUND', message: '대상을 찾을 수 없습니다.' } });
  });

  test('원칙 5.9 토큰 없는 /api의 없는 주소는 401, 토큰이 있으면 404이다', async () => {
    expect(await callApi(server.url, 'GET', '/api/unknown')).toMatchObject(UNAUTHENTICATED);
    expect(await callApi(server.url, 'GET', '/api/auth/refresh')).toMatchObject(UNAUTHENTICATED);
    const client = await createClient(server.url, 1);
    expect(await client('GET', '/api/unknown')).toEqual(NOT_FOUND);
  });

  test('원칙 3.5 올바른 JSON은 본문 해석을 통과한다', async () => {
    expect((await postJson('{"title":"회의"}')).status).toBe(404);
  });

  test.each([
    ['깨진 JSON', '{"title": body-marker'],
    ['너무 큰 본문', JSON.stringify({ title: 'body-marker'.repeat(20_000) })],
  ])('원칙 3.5 %s은 400이다', async (_name, body) => {
    const response = await postJson(body);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: { code: 'VALIDATION_FAILED', message: '입력한 값을 확인하세요.' },
    });
    await vi.waitFor(() => expect(console.log).toHaveBeenCalledOnce());
    expect(JSON.stringify([console.log.mock.calls, console.error.mock.calls])).not.toContain('body-marker');
  });

  test('원칙 5.16 요청마다 JSON 한 줄을 남긴다', async () => {
    await fetch(`${server.url}/unknown?title=query-marker`);
    await vi.waitFor(() => expect(console.log).toHaveBeenCalledOnce());
    const [line] = console.log.mock.calls[0];
    expect(line).not.toContain('\n');
    expect(JSON.parse(line)).toEqual({
      method: 'GET',
      path: '/unknown',
      status: 404,
      durationMs: expect.any(Number),
      userId: null,
    });
  });
});
