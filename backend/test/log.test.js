import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { logEvent } from '../src/log.js';

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

function writeLog(event, data) {
  console.log.mockClear();
  logEvent(event, data);
  expect(console.log.mock.calls).toEqual([[expect.any(String)]]);
  return console.log.mock.calls[0][0];
}

describe('업무 로그', () => {
  test('원칙 5.16 이벤트와 데이터를 JSON 한 줄로 남긴다', () => {
    const data = { userId: 1, after: { startDate: '2026-12-16', startTime: null }, categoryIds: [3, 4], memo: '첫 줄\n둘째 줄' };
    const line = writeLog('schedule_created', data);
    expect(line).not.toContain('\n');
    expect(JSON.parse(line)).toEqual({ event: 'schedule_created', ...data });
  });

  test.each([
    'password', 'passwordHash', 'password_hash', 'accessToken', 'refreshToken', 'cookie', 'Set-Cookie', 'Authorization',
    'jwtSecret', 'tokenHash', 'email', 'ownerEmail', 'EMAIL',
  ])('원칙 5.16 중첩된 객체와 배열에서도 민감한 키의 값을 가린다: %s', (key) => {
    const line = writeLog('test', {
      userId: 1,
      [key]: 'secret-marker',
      nested: { [key]: { deep: 'secret-marker' } },
      list: [{ id: 2, [key]: ['secret-marker'] }],
    });
    expect(JSON.parse(line)).toEqual({
      event: 'test', userId: 1, [key]: '***', nested: { [key]: '***' }, list: [{ id: 2, [key]: '***' }],
    });
  });

  test('원칙 5.16 개발과 배포 환경에서 똑같이 남긴다', () => {
    const lines = ['development', 'production'].map((environment) => {
      vi.stubEnv('NODE_ENV', environment);
      return writeLog('login_failed', { userId: null, email: 'minji@example.com' });
    });
    expect(lines).toEqual(Array(2).fill('{"event":"login_failed","userId":null,"email":"***"}'));
  });
});
