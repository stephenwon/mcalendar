import { createHash } from 'node:crypto';
import { decodeJwt, decodeProtectedHeader, SignJWT } from 'jose';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { config } from '../src/config.js';
import { pool } from '../src/db.js';
import { callApi, conflict, invalid, readEvents, resetDatabase, signAccessToken, startServer, UNAUTHENTICATED } from './setup.js';

const MINJI = { email: 'minji@example.com', password: 'password-marker', name: '민지' };
const ORIGIN_NOT_ALLOWED = {
  status: 403,
  body: { error: { code: 'ORIGIN_NOT_ALLOWED', message: '허용하지 않은 주소에서 보낸 요청입니다.' } },
};
let server;

beforeAll(async () => {
  server = await startServer(createApp());
});
afterAll(() => server.close());

beforeEach(async () => {
  await resetDatabase();
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

const request = (method, path, options) => callApi(server.url, method, `/api/auth${path}`, options);
const signup = (overrides) => request('POST', '/signup', { body: { ...MINJI, ...overrides } });
const getMe = (token) => request('GET', '/me', { token });
const sendCookie = (path, refreshToken, headers) =>
  request('POST', path, { headers: { Cookie: `refreshToken=${refreshToken}`, ...headers } });

function readCookie(response) {
  const [cookie] = response.headers.getSetCookie();
  const [pair, ...attributes] = cookie.split('; ');
  return { refreshToken: pair.slice('refreshToken='.length), attributes };
}

async function login(credentials = MINJI) {
  const response = await request('POST', '/login', { body: { email: credentials.email, password: credentials.password } });
  expect(response.status).toBe(200);
  return { accessToken: response.body.accessToken, ...readCookie(response) };
}

async function withConfig(overrides, callback) {
  const original = { ...config };
  Object.assign(config, overrides);
  try {
    return await callback();
  } finally {
    Object.assign(config, original);
  }
}

async function count(table) {
  const { rows } = await pool.query(`SELECT count(*)::int AS count FROM ${table}`);
  return rows[0].count;
}

describe('가입', () => {
  test("FR-01 가입하면 사용자와 '기본' 카테고리 1개가 생기고 로그인되지는 않는다", async () => {
    const response = await signup({ email: ' Minji@Example.com ', name: ' 민지 ' });
    const id = response.body.id;
    expect(response).toMatchObject({ status: 201 });
    expect(response.body).toEqual({ id: expect.any(Number), email: 'minji@example.com', name: '민지' });
    expect(response.headers.getSetCookie()).toEqual([]);

    const { rows } = await pool.query('SELECT id, owner_id, name, is_default FROM categories');
    expect(rows).toEqual([{ id: expect.any(Number), owner_id: id, name: '기본', is_default: true }]);
    expect(readEvents()).toEqual([{ event: 'user_signed_up', userId: id, defaultCategoryId: rows[0].id }]);
  });

  test('FR-01 카테고리 생성이 실패하면 사용자도 남지 않는다', async () => {
    try {
      await pool.query(`ALTER TABLE categories ADD CONSTRAINT test_reject_default CHECK (name <> '기본') NOT VALID`);
      expect(await signup()).toMatchObject({ status: 500, body: { error: { code: 'INTERNAL_ERROR' } } });
    } finally {
      await pool.query('ALTER TABLE categories DROP CONSTRAINT IF EXISTS test_reject_default');
    }
    expect(await count('users')).toBe(0);
    expect(readEvents()).toEqual([]);
  });

  test('A-20 대소문자만 다른 이메일로 가입하면 409이고, 그 이메일로 로그인은 된다', async () => {
    await signup();
    const message = '이미 가입된 이메일입니다.';
    expect(await signup({ email: 'MINJI@Example.com' })).toMatchObject(
      conflict('EMAIL_ALREADY_REGISTERED', message, { fields: { email: message } }),
    );
    expect(await count('users')).toBe(1);
    await login({ ...MINJI, email: ' Minji@Example.COM ' });
  });

  test.each([
    ['형식이 틀린 이메일', { email: 'abc' }, { email: '올바른 이메일 주소를 입력하세요.' }],
    ['7자 비밀번호', { password: '1234567' }, { password: '비밀번호는 8자 이상이어야 합니다.' }],
    ['21자 이름', { name: '가'.repeat(21) }, { name: '이름은 20자 이내여야 합니다.' }],
    [
      '빈 칸',
      { email: undefined, password: '', name: ' ' },
      { email: '올바른 이메일 주소를 입력하세요.', password: '비밀번호는 8자 이상이어야 합니다.', name: '이름을 입력하세요.' },
    ],
  ])('FR-01 %s이면 400이고 가입되지 않는다', async (_name, overrides, fields) => {
    const { status, body } = await signup(overrides);
    expect({ status, body }).toEqual(invalid(fields));
    expect(await count('users')).toBe(0);
  });

  test('원칙 1.3 본문이 없으면 400이다', async () => {
    for (const path of ['/signup', '/login']) {
      const { status, body } = await request('POST', path);
      expect({ status, body }, path).toEqual(invalid());
    }
  });
});

describe('로그인', () => {
  test('FR-02 없는 이메일과 틀린 비밀번호의 응답이 같다', async () => {
    const { body: user } = await signup();
    console.log.mockClear();
    const attempt = (email, password) => request('POST', '/login', { body: { email, password } });
    const responses = [await attempt('nobody@example.com', MINJI.password), await attempt(MINJI.email, 'wrong-password')];
    for (const { status, body, headers } of responses) {
      expect({ status, body }).toEqual({
        status: 401,
        body: { error: { code: 'INVALID_CREDENTIALS', message: '이메일 또는 비밀번호가 올바르지 않습니다.' } },
      });
      expect(headers.getSetCookie()).toEqual([]);
    }
    expect(await count('refresh_tokens')).toBe(0);
    expect(readEvents()).toEqual([
      { event: 'login_failed', userId: null },
      { event: 'login_failed', userId: user.id },
    ]);
  });

  test('FR-02 빈 칸이면 400이다', async () => {
    const { status, body } = await request('POST', '/login', { body: { email: ' ', password: '' } });
    expect({ status, body }).toEqual(invalid({ email: '이메일을 입력하세요.', password: '비밀번호를 입력하세요.' }));
  });

  test('원칙 5.4 쿠키에 HttpOnly, Path=/api/auth가 있고 개발은 SameSite=Strict, production은 SameSite=None, Secure, Partitioned이다', async () => {
    await signup();
    const { attributes } = await login();
    expect(attributes).toEqual(expect.arrayContaining(['HttpOnly', 'SameSite=Strict', 'Path=/api/auth']));
    expect(attributes).not.toContain('Secure');

    const production = await withConfig({ isProduction: true }, () => login());
    expect(production.attributes).toEqual(
      expect.arrayContaining(['HttpOnly', 'SameSite=None', 'Path=/api/auth', 'Secure', 'Partitioned']),
    );
    expect(production.attributes).not.toContain('SameSite=Strict');
  });

  test('원칙 5.1 두 토큰의 유효 기간이 설정 값을 따르고, JWT에는 ID와 시각만 있다', async () => {
    const { body: user } = await signup();
    const { accessToken, attributes } = await withConfig({ accessTokenTtlMinutes: 5, refreshTokenTtlDays: 7 }, () => login());
    const payload = decodeJwt(accessToken);
    expect(payload).toEqual({ sub: String(user.id), iat: expect.any(Number), exp: payload.iat + 5 * 60 });
    expect(decodeProtectedHeader(accessToken).alg).toBe('HS256');
    expect(attributes).toContain(`Max-Age=${7 * 24 * 60 * 60}`);
    const { rows } = await pool.query(
      `SELECT expires_at BETWEEN now() + interval '7 days' - interval '1 minute' AND now() + interval '7 days' AS valid
       FROM refresh_tokens`,
    );
    expect(rows).toEqual([{ valid: true }]);
  });

  test('T-03 로그인하면 그 사용자의 만료된 토큰만 지운다', async () => {
    await signup();
    const junho = { ...MINJI, email: 'junho@example.com' };
    const { body: other } = await signup(junho);
    await login();
    await login(junho);
    await pool.query(`UPDATE refresh_tokens SET expires_at = now() - interval '1 second'`);
    const { refreshToken } = await login();
    const { rows } = await pool.query('SELECT token_hash, user_id FROM refresh_tokens ORDER BY expires_at');
    expect(rows).toHaveLength(2);
    expect(rows[0].user_id).toBe(other.id);
    expect(rows[1].token_hash).toEqual(createHash('sha256').update(refreshToken).digest());
  });
});

describe('액세스 토큰', () => {
  const key = (secret = config.jwtSecret) => new TextEncoder().encode(secret);
  const sign = (alg = 'HS256', expiresAt = '15m', secret) =>
    new SignJWT({}).setProtectedHeader({ alg }).setSubject('1').setIssuedAt().setExpirationTime(expiresAt).sign(key(secret));
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');

  test('FR-02 내 정보를 조회한다', async () => {
    const { body: user } = await signup();
    const { accessToken } = await login();
    expect(await getMe(accessToken)).toMatchObject({ status: 200, body: user });
  });

  test.each([
    ['없는 토큰', () => undefined],
    ['JWT가 아닌 토큰', () => 'abc'],
    ['만료된 토큰', () => sign('HS256', Math.floor(Date.now() / 1000) - 60)],
    ['다른 키로 서명한 토큰', () => sign('HS256', '15m', 'x'.repeat(32))],
    ['HS512로 바꾼 토큰', () => sign('HS512', '15m', config.jwtSecret)],
    [
      '내용을 바꾼 토큰',
      async () => {
        const [header, , signature] = (await sign()).split('.');
        return [header, encode({ ...decodeJwt(await sign()), sub: '2' }), signature].join('.');
      },
    ],
    ['서명이 없는 alg=none 토큰', async () => `${encode({ alg: 'none' })}.${encode(decodeJwt(await sign()))}.`],
    ['사용자가 없는 토큰', () => signAccessToken(999)],
  ])('원칙 5.5 %s은 401이다', async (_name, createToken) => {
    await signup();
    await signup({ email: 'junho@example.com' });
    expect((await getMe(await sign())).status).toBe(200); // 같은 방법으로 만든 정상 토큰은 통과한다
    const { status, body } = await getMe(await createToken());
    expect({ status, body }).toEqual(UNAUTHENTICATED);
  });

  test('원칙 5.8 다른 API는 쿠키로 인증하지 않는다', async () => {
    await signup();
    const { refreshToken } = await login();
    expect(await request('GET', '/me', { headers: { Cookie: `refreshToken=${refreshToken}` } })).toMatchObject(UNAUTHENTICATED);
  });
});

describe('재발급과 로그아웃', () => {
  let session;
  let userId;
  beforeEach(async () => {
    userId = (await signup()).body.id;
    session = await login();
    console.log.mockClear();
  });

  test('FR-02 재발급한 토큰을 쓸 수 있고 리프레시 토큰은 바뀌지 않는다', async () => {
    const response = await sendCookie('/refresh', session.refreshToken);
    expect(response).toMatchObject({ status: 200, body: { accessToken: expect.any(String) } });
    expect(Object.keys(response.body)).toEqual(['accessToken']);
    expect(response.headers.getSetCookie()).toEqual([]);
    expect((await getMe(response.body.accessToken)).body.id).toBe(userId);
    expect(readEvents()).toEqual([{ event: 'access_refreshed', userId }]);
  });

  test('FR-02 쿠키가 없거나, 모르는 토큰이거나, 만료된 토큰이면 재발급하지 않는다', async () => {
    expect(await request('POST', '/refresh')).toMatchObject(UNAUTHENTICATED);
    expect(await sendCookie('/refresh', 'unknown')).toMatchObject(UNAUTHENTICATED);
    await pool.query('UPDATE refresh_tokens SET expires_at = now()');
    expect(await sendCookie('/refresh', session.refreshToken)).toMatchObject(UNAUTHENTICATED);
  });

  test('FR-02 로그아웃한 리프레시 토큰으로 재발급하면 401이고 다른 로그인은 유지된다', async () => {
    const other = await login();
    console.log.mockClear();
    const response = await sendCookie('/logout', session.refreshToken);
    expect(response).toMatchObject({ status: 204, body: null });
    const cookie = readCookie(response);
    expect(cookie.refreshToken).toBe('');
    expect(cookie.attributes).toEqual(expect.arrayContaining(['Max-Age=0', 'HttpOnly', 'SameSite=Strict', 'Path=/api/auth']));

    expect(await sendCookie('/refresh', session.refreshToken)).toMatchObject(UNAUTHENTICATED);
    expect((await sendCookie('/refresh', other.refreshToken)).status).toBe(200);
    expect(readEvents()[0]).toEqual({ event: 'logged_out', userId });
  });

  test('원칙 5.7 쿠키가 없거나 이미 로그아웃했어도 204이다', async () => {
    await sendCookie('/logout', session.refreshToken);
    expect((await sendCookie('/logout', session.refreshToken)).status).toBe(204);
    expect((await request('POST', '/logout')).status).toBe(204);
    expect(readEvents()).toHaveLength(1);
  });

  test.each(['/refresh', '/logout'])('원칙 5.8 다른 Origin의 %s는 403이고 토큰이 남는다', async (path) => {
    const { status, body, headers } = await sendCookie(path, session.refreshToken, { Origin: 'https://other.example.com' });
    expect({ status, body }).toEqual(ORIGIN_NOT_ALLOWED);
    expect(headers.getSetCookie()).toEqual([]);
    expect(await count('refresh_tokens')).toBe(1);
    expect((await sendCookie('/refresh', session.refreshToken)).status).toBe(200); // Origin이 없으면 처리한다
  });

  test('원칙 5.8 CORS_ORIGIN의 재발급과 로그아웃은 처리한다', async () => {
    const origin = { Origin: config.corsOrigin };
    expect((await sendCookie('/refresh', session.refreshToken, origin)).status).toBe(200);
    expect((await sendCookie('/logout', session.refreshToken, origin)).status).toBe(204);
    expect(await count('refresh_tokens')).toBe(0);
  });
});

test('NFR-01 DB와 로그, 응답에 비밀번호와 리프레시 토큰의 원문이 없다', async () => {
  const responses = [await signup(), await signup({ email: 'junho@example.com' })];
  const { accessToken, refreshToken } = await login();
  await request('POST', '/login', { body: { email: MINJI.email, password: 'wrong-marker' } });
  responses.push(await sendCookie('/refresh', refreshToken), await getMe(accessToken));

  const { rows: users } = await pool.query('SELECT password_hash FROM users');
  expect(new Set(users.map((user) => user.password_hash)).size).toBe(2); // 솔트가 달라 같은 비밀번호도 다르다
  const { rows: tokens } = await pool.query('SELECT token_hash FROM refresh_tokens');
  expect(tokens).toEqual([{ token_hash: createHash('sha256').update(refreshToken).digest() }]);

  responses.push(await sendCookie('/logout', refreshToken));
  // 마지막 요청의 로그까지 남은 뒤에 확인한다
  await vi.waitFor(() => expect(console.log.mock.calls.join()).toContain('"path":"/api/auth/logout"'));
  const bodies = JSON.stringify([users, responses.map((response) => response.body)]);
  const logs = JSON.stringify([console.log.mock.calls, console.error.mock.calls]);
  for (const secret of [MINJI.password, refreshToken]) {
    expect(bodies).not.toContain(secret);
    expect(logs).not.toContain(secret);
  }
  for (const secret of ['wrong-marker', accessToken, 'example.com', MINJI.name]) expect(logs).not.toContain(secret);
  expect(readEvents().map((entry) => entry.event)).toEqual([
    'user_signed_up', 'user_signed_up', 'login_succeeded', 'login_failed', 'access_refreshed', 'logged_out',
  ]);
});
