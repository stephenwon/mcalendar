import { spawnSync } from 'node:child_process';
import { describe, expect, test } from 'vitest';
import { parseConfig } from '../src/config.js';

const valid = { DATABASE_URL: 'postgresql://user:password@localhost:5432/mcalendar', JWT_SECRET: 'a'.repeat(32) };
const parse = (overrides) => parseConfig({ ...valid, ...overrides });

describe('환경 변수', () => {
  test('원칙 5.1 기본값을 쓴다', () => {
    expect(parse()).toEqual({
      databaseUrl: valid.DATABASE_URL,
      jwtSecret: valid.JWT_SECRET,
      accessTokenTtlMinutes: 15,
      refreshTokenTtlDays: 30,
      corsOrigin: 'http://localhost:5173',
      port: 3000,
      isProduction: false,
    });
  });

  test('원칙 5.1 지정한 값을 쓴다', () => {
    expect(
      parse({
        ACCESS_TOKEN_TTL_MINUTES: '5',
        REFRESH_TOKEN_TTL_DAYS: '7',
        CORS_ORIGIN: 'https://app.example.com',
        PORT: '8080',
        NODE_ENV: 'production',
      }),
    ).toMatchObject({
      accessTokenTtlMinutes: 5,
      refreshTokenTtlDays: 7,
      corsOrigin: 'https://app.example.com',
      port: 8080,
      isProduction: true,
    });
  });

  test.each(['DATABASE_URL', 'JWT_SECRET'])('원칙 5.1 필수 환경 변수가 없으면 거부한다: %s', (name) => {
    expect(() => parse({ [name]: undefined })).toThrow(name);
    expect(() => parse({ [name]: '' })).toThrow(name);
  });

  test.each(['not-a-url', 'mysql://user:password@localhost/mcalendar'])(
    '원칙 5.1 PostgreSQL 주소가 아닌 DATABASE_URL을 거부한다: %s',
    (value) => {
      expect(() => parse({ DATABASE_URL: value })).toThrow('DATABASE_URL');
    },
  );

  test('원칙 5.1 JWT_SECRET은 글자 수가 아니라 32바이트로 잰다', () => {
    expect(() => parse({ JWT_SECRET: 'a'.repeat(31) })).toThrow('JWT_SECRET');
    expect(() => parse({ JWT_SECRET: 'a'.repeat(32) })).not.toThrow();
    expect(() => parse({ JWT_SECRET: '가'.repeat(11) })).not.toThrow(); // 33바이트
  });

  test.each(['ACCESS_TOKEN_TTL_MINUTES', 'REFRESH_TOKEN_TTL_DAYS'])(
    '원칙 5.1 토큰 유효 기간이 1 이상의 정수가 아니면 거부한다: %s',
    (name) => {
      for (const value of ['0', '-1', '1.5', 'abc']) {
        expect(() => parse({ [name]: value }), value).toThrow(name);
      }
      expect(() => parse({ [name]: '1' })).not.toThrow();
    },
  );

  test('원칙 5.1 PORT가 1~65535의 정수가 아니면 거부한다', () => {
    for (const value of ['0', '65536', '1.5', 'abc']) {
      expect(() => parse({ PORT: value }), value).toThrow('PORT');
    }
    expect(parse({ PORT: '65535' }).port).toBe(65535);
  });

  test('원칙 5.1 CORS_ORIGIN이 *이거나 경로나 끝의 /가 있으면 거부한다', () => {
    for (const value of ['*', 'http://localhost:5173/', 'http://localhost:5173/app', 'ftp://localhost', 'localhost']) {
      expect(() => parse({ CORS_ORIGIN: value }), value).toThrow('CORS_ORIGIN');
    }
  });

  test('원칙 5.1 production에서 https가 아니면 거부한다', () => {
    const production = { NODE_ENV: 'production' };
    expect(() => parse({ ...production, CORS_ORIGIN: 'http://app.example.com' })).toThrow('CORS_ORIGIN');
    expect(() => parse(production)).toThrow('CORS_ORIGIN'); // 기본값이 http이다
    expect(() => parse({ ...production, CORS_ORIGIN: 'https://app.example.com' })).not.toThrow();
  });

  test.each([
    ['JWT_SECRET', 'leak-marker'],
    ['DATABASE_URL', 'postgresql://user:leak-marker@[bad'],
  ])('원칙 5.1 잘못된 설정이면 서버가 시작하지 않고 값을 출력하지 않는다: %s', (name, value) => {
    const result = spawnSync(process.execPath, ['src/server.js'], {
      env: { ...process.env, ...valid, [name]: value },
      encoding: 'utf8',
      timeout: 10_000, // 거부하지 않고 시작해 버리면 여기서 끊기고 status가 null이 된다
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(name);
    expect(result.stdout + result.stderr).not.toContain('leak-marker');
  });
});
