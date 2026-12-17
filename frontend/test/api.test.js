import { beforeEach, describe, expect, test, vi } from 'vitest';

const BASE = 'http://localhost:3000';
const json = (status, body) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const ok = (body) => json(200, body);
const fail = (status, code, message = '메시지', extra = {}) => json(status, { error: { code, message, ...extra } });
const noContent = () => new Response(null, { status: 204 });
const deferred = () => {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
};
// 실제 시간 지연이 아니라 대기 중인 마이크로태스크와 타이머를 한 번 비우는 용도이다
const flush = () => new Promise((r) => setTimeout(r, 0));

// 핸들러는 (헤더, 그 경로의 n번째 호출, init)을 받아 Response나 Promise를 돌려준다
function stub(handlers = {}) {
  const count = {};
  const all = {
    '/api/auth/login': () => ok({ accessToken: 'A' }),
    '/api/auth/logout': () => noContent(),
    '/api/auth/refresh': () => ok({ accessToken: 'B' }),
    ...handlers,
  };
  const fn = vi.fn(async (url, init = {}) => {
    const path = String(url).slice(BASE.length);
    count[path] = (count[path] ?? 0) + 1;
    if (!all[path]) throw new Error(`예상하지 못한 요청: ${path}`);
    return all[path](new Headers(init.headers), count[path], init);
  });
  vi.stubGlobal('fetch', fn);
  return fn;
}
const callsOf = (fn, path) => fn.mock.calls.filter(([url]) => url === BASE + path);
const authOf = ([, init]) => new Headers(init?.headers).get('Authorization');
const byToken = (token) => (h) => (h.get('Authorization') === `Bearer ${token}` ? ok({ ok: true }) : fail(401, 'UNAUTHENTICATED'));

const credentials = { email: 'a@b.c', password: 'pw-12345678' };

let api;
let listener;
beforeEach(async () => {
  vi.resetModules();
  api = await import('../src/api.js');
  listener = vi.fn();
  api.onSessionLost(listener);
});

describe('요청 전송', () => {
  test('원칙 5.3 API 서버의 주소로 직접 요청한다', async () => {
    const fetch = stub({ '/api/categories?x=1': () => ok([{ id: 1 }]) });
    await expect(api.request('/api/categories?x=1')).resolves.toEqual([{ id: 1 }]);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0][0]).toBe('http://localhost:3000/api/categories?x=1');
  });

  test('원칙 3.5 GET은 본문과 Content-Type 없이, body가 있으면 JSON으로 보낸다', async () => {
    const fetch = stub({ '/api/get': () => ok({}), '/api/patch': () => ok({}) });
    await api.request('/api/get');
    await api.request('/api/patch', { method: 'PATCH', body: { title: '회의', n: 1 } });
    const [, get] = fetch.mock.calls[0];
    const [, patch] = fetch.mock.calls[1];
    expect(get.method ?? 'GET').toBe('GET');
    expect(get.body).toBeUndefined();
    expect(new Headers(get.headers).get('Content-Type')).toBeNull();
    expect(patch.method).toBe('PATCH');
    expect(JSON.parse(patch.body)).toEqual({ title: '회의', n: 1 });
    expect(new Headers(patch.headers).get('Content-Type')).toBe('application/json');
  });

  test('원칙 5.4 로그인과 재발급 뒤에도 localStorage와 sessionStorage가 비어 있다', async () => {
    stub({ '/api/auth/refresh': () => ok({ accessToken: 'tok-in-storage' }) });
    await api.login(credentials);
    await api.refreshAccessToken();
    expect(localStorage).toHaveLength(0);
    expect(sessionStorage).toHaveLength(0);
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain('tok');
  });

  test('원칙 5.4 토큰이 있을 때만 Authorization을 붙이고 login은 토큰을 돌려주지 않는다', async () => {
    const fetch = stub({ '/api/x': () => ok({}) });
    await api.request('/api/x');
    expect(authOf(fetch.mock.calls[0])).toBeNull();
    const result = await api.login(credentials);
    expect(result).toBeUndefined();
    await api.request('/api/x');
    expect(authOf(fetch.mock.calls[2])).toBe('Bearer A');
    expect(Object.keys(api).sort()).toEqual(
      ['ApiError', 'login', 'logout', 'onSessionLost', 'refreshAccessToken', 'request', 'signup'],
    );
  });

  test('원칙 5.8 로그인, 재발급, 로그아웃에만 쿠키를 보낸다', async () => {
    const fetch = stub({
      '/api/auth/signup': () => json(201, { id: 1, email: 'a@b.c', name: '민지' }),
      '/api/x': () => ok({}),
    });
    await api.login(credentials); // 0
    const user = await api.signup({ email: 'a@b.c', password: 'pw-12345678', name: '민지' }); // 1
    await api.refreshAccessToken(); // 2
    await api.request('/api/x'); // 3
    await api.logout(); // 4
    expect(user).toEqual({ id: 1, email: 'a@b.c', name: '민지' });

    const cookie = fetch.mock.calls.map(([, init]) => init?.credentials);
    expect(cookie).toEqual(['include', undefined, 'include', undefined, 'include']);
    // 토큰을 가진 채로도 인증이 필요 없는 요청과 쿠키 요청에는 Authorization을 붙이지 않는다
    expect(fetch.mock.calls.map(authOf)).toEqual([null, null, null, 'Bearer B', null]);
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual(credentials);
    expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({ email: 'a@b.c', password: 'pw-12345678', name: '민지' });
    expect(fetch.mock.calls.map(([, init]) => init.method)).toEqual(['POST', 'POST', 'POST', 'GET', 'POST']);
  });

  test('원칙 5.7 로그아웃하면 토큰을 비우고 알리지 않는다', async () => {
    const fetch = stub({ '/api/x': () => ok({}) });
    await api.login(credentials);
    await api.request('/api/x');
    await expect(api.logout()).resolves.toBeUndefined();
    await api.request('/api/x');
    expect(callsOf(fetch, '/api/auth/logout')).toHaveLength(1);
    expect([authOf(fetch.mock.calls[1]), authOf(fetch.mock.calls[3])]).toEqual(['Bearer A', null]);
    expect(listener).not.toHaveBeenCalled();
  });

  test('원칙 5.7 로그아웃에 실패하면 토큰을 유지하고 오류를 던진다', async () => {
    const fetch = stub({
      '/api/auth/logout': () => fail(500, 'INTERNAL_ERROR'),
      '/api/x': () => ok({}),
    });
    await api.login(credentials);
    await expect(api.logout()).rejects.toMatchObject({ status: 500, code: 'INTERNAL_ERROR' });
    await api.request('/api/x');
    expect(authOf(fetch.mock.calls[2])).toBe('Bearer A');
    expect(listener).not.toHaveBeenCalled();
  });

  test('원칙 5.7 로그인에 실패하면 이전 토큰을 유지한다', async () => {
    const fetch = stub({
      '/api/auth/login': (h, n) => (n === 1 ? ok({ accessToken: 'A' }) : fail(401, 'INVALID_CREDENTIALS')),
      '/api/x': () => ok({}),
    });
    await api.login(credentials);
    await expect(api.login(credentials)).rejects.toMatchObject({ status: 401, code: 'INVALID_CREDENTIALS' });
    await api.request('/api/x');
    expect(authOf(fetch.mock.calls[2])).toBe('Bearer A');
    expect(callsOf(fetch, '/api/auth/refresh')).toHaveLength(0);
  });
});

describe('응답 변환', () => {
  test('원칙 3.5 204는 본문을 읽지 않고 undefined이다', async () => {
    stub({ '/api/x': () => noContent() });
    await expect(api.request('/api/x', { method: 'DELETE' })).resolves.toBeUndefined();
  });

  test('원칙 3.5 오류 JSON은 ApiError로 status, code, message, fields, details를 담는다', async () => {
    const details = { before: { a: 1 }, after: { a: 2 } };
    stub({
      '/api/v': () => fail(400, 'VALIDATION_FAILED', '입력한 값을 확인하세요.', { fields: { title: '필수' } }),
      '/api/d': () => fail(409, 'COMPLETION_RESET_REQUIRED', '초기화 확인이 필요합니다.', { details }),
      '/api/n': () => fail(404, 'NOT_FOUND', '없습니다.'),
    });
    const v = await api.request('/api/v').catch((e) => e);
    expect(v).toBeInstanceOf(api.ApiError);
    expect(v).toBeInstanceOf(Error);
    expect(v).toMatchObject({ status: 400, code: 'VALIDATION_FAILED', message: '입력한 값을 확인하세요.', fields: { title: '필수' } });
    expect(v.details).toBeUndefined();
    const d = await api.request('/api/d').catch((e) => e);
    expect(d).toMatchObject({ status: 409, code: 'COMPLETION_RESET_REQUIRED', details });
    expect(d.fields).toBeUndefined();
    const n = await api.request('/api/n').catch((e) => e);
    expect(n.fields).toBeUndefined();
    expect(n.details).toBeUndefined();
  });

  test('원칙 3.5 fetch가 거부되면 NETWORK_ERROR, status 0이다', async () => {
    stub({ '/api/x': () => { throw new TypeError('Failed to fetch'); } });
    const e = await api.request('/api/x').catch((x) => x);
    expect(e).toBeInstanceOf(api.ApiError);
    expect(e).toMatchObject({ status: 0, code: 'NETWORK_ERROR', message: '서버에 연결하지 못했습니다.' });
  });

  test('원칙 3.5 본문을 받는 중 끊기면 NETWORK_ERROR, status 0이다', async () => {
    const body = new ReadableStream({ start: (c) => c.error(new TypeError('terminated')) });
    stub({ '/api/x': () => new Response(body, { status: 200, headers: { 'Content-Type': 'application/json' } }) });
    await expect(api.request('/api/x')).rejects.toMatchObject({ status: 0, code: 'NETWORK_ERROR' });
  });

  test.each([
    ['HTML 502', () => new Response('<html>Bad Gateway</html>', { status: 502, headers: { 'Content-Type': 'text/html' } }), 502],
    ['빈 200', () => new Response('', { status: 200 }), 200],
    ['JSON이 아닌 200', () => new Response('ok', { status: 200 }), 200],
    ['code가 없는 오류 JSON', () => json(500, { error: { message: '코드 없음' } }), 500],
    ['error가 없는 오류 JSON', () => json(400, { message: 'x' }), 400],
  ])('원칙 3.5 %s는 실제 status와 INVALID_RESPONSE이다', async (_, response, status) => {
    stub({ '/api/x': response });
    const e = await api.request('/api/x').catch((x) => x);
    expect(e).toBeInstanceOf(api.ApiError);
    expect(e).toMatchObject({ status, code: 'INVALID_RESPONSE', message: '서버 응답을 읽지 못했습니다.' });
  });
});

describe('재발급', () => {
  test('원칙 5.6 동시에 두 요청이 401을 받아도 재발급은 한 번이고 모두 성공한다', async () => {
    const gate = deferred();
    const fetch = stub({
      '/api/auth/refresh': () => gate.promise,
      '/api/a': (h) => (h.get('Authorization') === 'Bearer B' ? ok({ id: 'a' }) : fail(401, 'UNAUTHENTICATED')),
      '/api/b': (h) => (h.get('Authorization') === 'Bearer B' ? ok({ id: 'b' }) : fail(401, 'UNAUTHENTICATED')),
    });
    await api.login(credentials);
    const both = Promise.all([api.request('/api/a'), api.request('/api/b')]);
    await flush(); // 두 요청이 모두 401을 받고 재발급을 기다리는 상태
    expect(callsOf(fetch, '/api/auth/refresh')).toHaveLength(1);
    gate.resolve(ok({ accessToken: 'B' }));
    await expect(both).resolves.toEqual([{ id: 'a' }, { id: 'b' }]);

    expect(callsOf(fetch, '/api/auth/refresh')).toHaveLength(1);
    expect(authOf(callsOf(fetch, '/api/auth/refresh')[0])).toBeNull();
    expect(callsOf(fetch, '/api/a').map(authOf)).toEqual(['Bearer A', 'Bearer B']);
    expect(callsOf(fetch, '/api/b').map(authOf)).toEqual(['Bearer A', 'Bearer B']);
  });

  test('원칙 5.6 refreshAccessToken을 동시에 부르면 같은 재발급을 기다리고, 끝난 뒤에는 새로 요청한다', async () => {
    const fetch = stub();
    const [p1, p2] = [api.refreshAccessToken(), api.refreshAccessToken()];
    await Promise.all([p1, p2]);
    expect(callsOf(fetch, '/api/auth/refresh')).toHaveLength(1);
    await api.refreshAccessToken();
    expect(callsOf(fetch, '/api/auth/refresh')).toHaveLength(2);
  });

  test('원칙 5.6 재발급이 끝난 뒤 도착한 이전 토큰의 401은 재발급 없이 다시 보낸다', async () => {
    const late = deferred();
    const fetch = stub({
      '/api/a': (h, n) => (n === 1 ? late.promise : byToken('B')(h)),
      '/api/b': byToken('B'),
    });
    await api.login(credentials);
    const ra = api.request('/api/a'); // Bearer A로 나가 응답이 늦는다
    await expect(api.request('/api/b')).resolves.toEqual({ ok: true }); // 이 요청이 재발급을 끝낸다
    expect(callsOf(fetch, '/api/auth/refresh')).toHaveLength(1);

    late.resolve(fail(401, 'UNAUTHENTICATED'));
    await expect(ra).resolves.toEqual({ ok: true });
    expect(callsOf(fetch, '/api/auth/refresh')).toHaveLength(1);
    expect(callsOf(fetch, '/api/a').map(authOf)).toEqual(['Bearer A', 'Bearer B']);
  });

  test('원칙 5.6 다시 보낸 요청도 401이면 한 번만 보내고 멈춘다', async () => {
    const fetch = stub({ '/api/a': () => fail(401, 'UNAUTHENTICATED', '또 401') });
    await api.login(credentials);
    await expect(api.request('/api/a')).rejects.toMatchObject({ status: 401, code: 'UNAUTHENTICATED', message: '또 401' });
    expect(callsOf(fetch, '/api/a')).toHaveLength(2);
    expect(callsOf(fetch, '/api/auth/refresh')).toHaveLength(1);
    expect(listener).not.toHaveBeenCalled();
  });

  test('원칙 5.6 재발급을 기다리는 중 로그아웃하면 다시 보내지 않고 늦은 토큰을 버린다', async () => {
    const gate = deferred();
    const fetch = stub({
      '/api/auth/refresh': () => gate.promise,
      '/api/a': (h, n) => (n === 1 ? fail(401, 'UNAUTHENTICATED') : ok({})),
      '/api/c': () => ok({}),
    });
    await api.login(credentials);
    const pending = expect(api.request('/api/a')).rejects.toMatchObject({ status: 401 });
    await flush();
    expect(callsOf(fetch, '/api/auth/refresh')).toHaveLength(1);
    await api.logout();
    gate.resolve(ok({ accessToken: 'B' }));
    await pending;

    expect(callsOf(fetch, '/api/a')).toHaveLength(1);
    await api.request('/api/c');
    expect(authOf(callsOf(fetch, '/api/c')[0])).toBeNull(); // 늦게 온 B를 저장하지 않았다
  });

  test.each([
    ['200', () => ok({ accessToken: 'B' })],
    ['401', () => fail(401, 'UNAUTHENTICATED')],
  ])('원칙 5.6 재발급 중 로그인하면 늦은 %s이 새 토큰을 바꾸지 않고 알리지 않는다', async (_, late) => {
    const gate = deferred();
    const fetch = stub({
      '/api/auth/login': (h, n) => ok({ accessToken: n === 1 ? 'A' : 'C' }),
      '/api/auth/refresh': () => gate.promise,
      '/api/a': () => fail(401, 'UNAUTHENTICATED'),
      '/api/c': () => ok({}),
    });
    await api.login(credentials);
    const pending = expect(api.request('/api/a')).rejects.toMatchObject({ status: 401 });
    await flush();
    await api.login(credentials); // 다른 사용자로 로그인한 경우
    gate.resolve(late());
    await pending;

    expect(callsOf(fetch, '/api/a')).toHaveLength(1); // 새 사용자로 다시 보내지 않는다
    expect(listener).not.toHaveBeenCalled();
    await api.request('/api/c');
    expect(authOf(callsOf(fetch, '/api/c')[0])).toBe('Bearer C');
  });

  test('원칙 6.2 재발급이 401이면 두 요청이 기다려도 한 번만 알리고 다음 요청에 토큰이 없다', async () => {
    const gate = deferred();
    const fetch = stub({
      '/api/auth/refresh': () => gate.promise,
      '/api/a': () => fail(401, 'UNAUTHENTICATED'),
      '/api/b': () => fail(401, 'UNAUTHENTICATED'),
      '/api/c': () => ok({}),
    });
    await api.login(credentials);
    const both = Promise.allSettled([api.request('/api/a'), api.request('/api/b')]);
    await flush();
    gate.resolve(fail(401, 'UNAUTHENTICATED', '로그인이 필요합니다.'));
    const results = await both;

    expect(results.map((r) => [r.status, r.reason?.status, r.reason?.code])).toEqual([
      ['rejected', 401, 'UNAUTHENTICATED'],
      ['rejected', 401, 'UNAUTHENTICATED'],
    ]);
    expect(callsOf(fetch, '/api/auth/refresh')).toHaveLength(1);
    expect(callsOf(fetch, '/api/a')).toHaveLength(1);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith();
    await api.request('/api/c');
    expect(authOf(callsOf(fetch, '/api/c')[0])).toBeNull();
  });

  test('원칙 6.2 처음 열 때의 재발급이 401이어도 한 번 알린다', async () => {
    stub({ '/api/auth/refresh': () => fail(401, 'UNAUTHENTICATED', '로그인이 필요합니다.') });
    await expect(api.refreshAccessToken()).rejects.toMatchObject({ status: 401, message: '로그인이 필요합니다.' });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  test.each([
    ['네트워크 오류', () => { throw new TypeError('Failed to fetch'); }, 0, 'NETWORK_ERROR'],
    ['500', () => fail(500, 'INTERNAL_ERROR'), 500, 'INTERNAL_ERROR'],
    ['403', () => fail(403, 'ORIGIN_NOT_ALLOWED'), 403, 'ORIGIN_NOT_ALLOWED'],
    ['INVALID_RESPONSE', () => new Response('<html>', { status: 200 }), 200, 'INVALID_RESPONSE'],
  ])('원칙 6.2 재발급이 %s이면 알리지 않고 토큰을 유지하며 그 오류로 거부한다', async (_, refresh, status, code) => {
    const fetch = stub({
      '/api/auth/refresh': refresh,
      '/api/a': (h, n) => (n === 1 ? fail(401, 'UNAUTHENTICATED') : ok({ again: true })),
    });
    await api.login(credentials);
    await expect(api.request('/api/a')).rejects.toMatchObject({ status, code });
    expect(listener).not.toHaveBeenCalled();
    expect(callsOf(fetch, '/api/a')).toHaveLength(1);

    await expect(api.request('/api/a')).resolves.toEqual({ again: true });
    expect(authOf(callsOf(fetch, '/api/a')[1])).toBe('Bearer A'); // 세션이 그대로이다
  });

  test.each([
    ['로그인', () => api.login(credentials), '/api/auth/login'],
    ['가입', () => api.signup({ ...credentials, name: '민지' }), '/api/auth/signup'],
    ['재발급', () => api.refreshAccessToken(), '/api/auth/refresh'],
  ])('원칙 5.6 %s의 401에는 재발급을 시도하지 않는다', async (_, run, path) => {
    const fetch = stub({
      '/api/auth/login': (h, n) => (n === 1 ? ok({ accessToken: 'A' }) : fail(401, 'INVALID_CREDENTIALS')),
      '/api/auth/signup': () => fail(401, 'UNAUTHENTICATED'),
      '/api/auth/refresh': () => fail(401, 'UNAUTHENTICATED'),
    });
    await api.login(credentials);
    fetch.mockClear();
    await expect(run()).rejects.toMatchObject({ status: 401 });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0][0]).toBe(BASE + path);
  });

  test('원칙 6.2 해제한 listener는 호출하지 않는다', async () => {
    stub({ '/api/auth/refresh': () => fail(401, 'UNAUTHENTICATED') });
    const off = api.onSessionLost(listener);
    expect(typeof off).toBe('function');
    off();
    await expect(api.refreshAccessToken()).rejects.toMatchObject({ status: 401 });
    expect(listener).not.toHaveBeenCalled();
  });

  test('원칙 6.2 listener는 하나만 보관하고 마지막 등록이 유효하다', async () => {
    stub({ '/api/auth/refresh': () => fail(401, 'UNAUTHENTICATED') });
    const second = vi.fn();
    api.onSessionLost(second);
    await expect(api.refreshAccessToken()).rejects.toMatchObject({ status: 401 });
    expect(second).toHaveBeenCalledTimes(1);
    expect(listener).not.toHaveBeenCalled();
  });

  test('원칙 6.2 listener 없이도 재발급 401을 거부로 알린다', async () => {
    vi.resetModules();
    const fresh = await import('../src/api.js');
    stub({ '/api/auth/refresh': () => fail(401, 'UNAUTHENTICATED') });
    await expect(fresh.refreshAccessToken()).rejects.toMatchObject({ status: 401 });
  });
});

// 서명은 검증하지 않으므로 sub만 읽을 수 있으면 된다. tag는 같은 사용자의 서로 다른 토큰을 만든다
const jwt = (sub, tag = '') => {
  const part = (o) => btoa(JSON.stringify(o)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
  return `${part({ alg: 'none' })}.${part({ sub, tag })}.sig`;
};

describe('다른 사용자의 재발급', () => {
  test('원칙 5.6 sub가 다른 재발급이면 한 번 알리고, 원래 요청은 401이며, 다시 보내지 않고 다음 요청에 토큰이 없다', async () => {
    const fetch = stub({
      '/api/auth/login': () => ok({ accessToken: jwt(1) }),
      '/api/auth/refresh': () => ok({ accessToken: jwt(2) }),
      '/api/a': () => fail(401, 'UNAUTHENTICATED', '만료'),
      '/api/c': () => ok({}),
    });
    await api.login(credentials);
    await expect(api.request('/api/a')).rejects.toMatchObject({
      status: 401,
      code: 'UNAUTHENTICATED',
      message: '로그인이 필요합니다.',
    });
    expect(callsOf(fetch, '/api/a')).toHaveLength(1);
    expect(callsOf(fetch, '/api/auth/refresh')).toHaveLength(1);
    expect(listener).toHaveBeenCalledTimes(1);

    await api.request('/api/c');
    expect(authOf(callsOf(fetch, '/api/c')[0])).toBeNull(); // 다른 사용자의 토큰을 저장하지 않았다
  });

  test('원칙 5.6 sub가 같으면 새 토큰으로 다시 보내고 알리지 않는다', async () => {
    const fetch = stub({
      '/api/auth/login': () => ok({ accessToken: jwt(1, 'old') }),
      '/api/auth/refresh': () => ok({ accessToken: jwt(1, 'new') }),
      '/api/a': (h) => (h.get('Authorization') === `Bearer ${jwt(1, 'new')}` ? ok({ ok: true }) : fail(401, 'UNAUTHENTICATED')),
    });
    await api.login(credentials);
    await expect(api.request('/api/a')).resolves.toEqual({ ok: true });
    expect(callsOf(fetch, '/api/a').map(authOf)).toEqual([`Bearer ${jwt(1, 'old')}`, `Bearer ${jwt(1, 'new')}`]);
    expect(listener).not.toHaveBeenCalled();
  });

  test('원칙 5.6 처음 재발급(이전 토큰 없음)은 sub를 비교하지 않는다', async () => {
    const fetch = stub({
      '/api/auth/refresh': () => ok({ accessToken: jwt(2) }),
      '/api/c': () => ok({}),
    });
    await expect(api.refreshAccessToken()).resolves.toBeUndefined();
    expect(listener).not.toHaveBeenCalled();
    await api.request('/api/c');
    expect(authOf(callsOf(fetch, '/api/c')[0])).toBe(`Bearer ${jwt(2)}`);
  });
});
