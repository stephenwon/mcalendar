import { beforeEach, describe, expect, test, vi } from 'vitest';

const json = (status, body) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

let logEvent;
beforeEach(async () => {
  vi.resetModules();
  ({ logEvent } = await import('../src/lib/log.js'));
});

function writeLog(event, data) {
  console.log.mockClear();
  logEvent(event, data);
  expect(console.log.mock.calls).toEqual([[expect.any(String)]]);
  return console.log.mock.calls[0][0];
}

describe('화면 로그', () => {
  test('원칙 5.16 이벤트와 데이터를 JSON 한 줄로 남긴다', () => {
    const data = { method: 'GET', path: '/api/x', status: 200, memo: '첫 줄\n둘째 줄' };
    const line = writeLog('api_request', data);
    expect(line).not.toContain('\n');
    expect(JSON.parse(line)).toEqual({ event: 'api_request', ...data });
  });

  test.each([
    'password', 'passwordHash', 'password_hash', 'accessToken', 'refreshToken', 'cookie', 'Set-Cookie', 'Authorization',
    'jwtSecret', 'tokenHash', 'email', 'ownerEmail', 'EMAIL',
  ])('원칙 5.16 중첩된 객체와 배열에서도 민감한 키의 값을 가린다: %s', (key) => {
    const line = writeLog('test', {
      id: 1,
      [key]: 'secret-marker',
      nested: { [key]: { deep: 'secret-marker' } },
      list: [{ id: 2, [key]: ['secret-marker'] }],
    });
    expect(JSON.parse(line)).toEqual({
      event: 'test', id: 1, [key]: '***', nested: { [key]: '***' }, list: [{ id: 2, [key]: '***' }],
    });
  });

  test('원칙 5.16 운영 빌드에서는 남기지 않는다', async () => {
    vi.stubEnv('DEV', false);
    vi.resetModules();
    const prod = await import('../src/lib/log.js');
    prod.logEvent('api_request', { method: 'GET' });
    expect(console.log).not.toHaveBeenCalled();
  });

  describe('api.js의 로그', () => {
    let api;
    beforeEach(async () => {
      api = await import('../src/api.js');
    });
    const events = () => console.log.mock.calls.map(([line]) => JSON.parse(line));

    test('원칙 5.16 API 로그에 쿼리, 본문, 토큰, 이메일, 메시지가 없다', async () => {
      vi.stubGlobal('fetch', vi.fn(async (url) => {
        if (url.endsWith('/api/auth/login')) return json(200, { accessToken: 'tok-secret-1' });
        if (url.includes('/api/schedules')) return json(400, { error: { code: 'VALIDATION_FAILED', message: '메시지-비공개', fields: { q: '필드-비공개' } } });
        throw new Error('unexpected');
      }));
      await api.login({ email: 'who@example.com', password: 'pw-secret-1' });
      await expect(api.request('/api/schedules?q=query-secret&page=2', { method: 'POST', body: { memo: 'body-secret' } }))
        .rejects.toMatchObject({ code: 'VALIDATION_FAILED' });

      const text = console.log.mock.calls.map(([line]) => line).join('\n');
      for (const secret of ['tok-secret-1', 'pw-secret-1', 'who@example.com', 'query-secret', 'page=2', 'body-secret', '메시지-비공개', '필드-비공개']) {
        expect(text).not.toContain(secret);
      }
      expect(events()).toEqual([
        expect.objectContaining({ event: 'api_request', method: 'POST', path: '/api/auth/login', status: 200 }),
        expect.objectContaining({ event: 'api_request', method: 'POST', path: '/api/schedules', status: 400, code: 'VALIDATION_FAILED' }),
      ]);
      for (const e of events()) {
        expect(Object.keys(e).every((k) => ['event', 'method', 'path', 'status', 'code'].includes(k))).toBe(true);
      }
    });

    test('원칙 5.16 네트워크 오류는 status 0으로 남긴다', async () => {
      vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
      await expect(api.request('/api/categories')).rejects.toMatchObject({ code: 'NETWORK_ERROR' });
      expect(events()).toEqual([
        expect.objectContaining({ event: 'api_request', method: 'GET', path: '/api/categories', status: 0, code: 'NETWORK_ERROR' }),
      ]);
    });

    test('원칙 5.16 재발급으로 다시 보내면 전송마다 남기고 토큰 저장을 한 번 남긴다', async () => {
      let first = true;
      vi.stubGlobal('fetch', vi.fn(async (url) => {
        if (url.endsWith('/api/auth/login')) return json(200, { accessToken: 'A' });
        if (url.endsWith('/api/auth/refresh')) return json(200, { accessToken: 'tok-secret-2' });
        if (first) { first = false; return json(401, { error: { code: 'UNAUTHENTICATED', message: 'm' } }); }
        return json(200, {});
      }));
      await api.login({ email: 'a@b.c', password: 'p' });
      console.log.mockClear();
      await api.request('/api/categories');
      expect(events().map((e) => [e.event, e.path, e.status])).toEqual([
        ['api_request', '/api/categories', 401],
        ['api_request', '/api/auth/refresh', 200],
        ['access_token_refreshed', undefined, undefined],
        ['api_request', '/api/categories', 200],
      ]);
      expect(console.log.mock.calls.map(([l]) => l).join('\n')).not.toContain('tok-secret-2');
    });

    test('원칙 5.16 재발급이 401이면 session_lost를 한 번 남긴다', async () => {
      vi.stubGlobal('fetch', vi.fn(async () => json(401, { error: { code: 'UNAUTHENTICATED', message: 'm' } })));
      await expect(api.refreshAccessToken()).rejects.toMatchObject({ status: 401 });
      expect(events().filter((e) => e.event === 'session_lost')).toHaveLength(1);
      expect(events().some((e) => e.event === 'access_token_refreshed')).toBe(false);
    });
  });
});

