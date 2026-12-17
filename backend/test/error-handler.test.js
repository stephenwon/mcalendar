import express from 'express';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { pool } from '../src/db.js';
import { AppError } from '../src/errors.js';
import { errorHandler } from '../src/middleware/error-handler.js';
import { requestLog } from '../src/middleware/request-log.js';
import { resetDatabase, seedScenario, startServer } from './setup.js';

// 요청마다 handler를 바꿔 끼우는 작은 앱. 제품의 미들웨어를 그대로 쓴다
let handler;
let server;

beforeAll(async () => {
  const app = express().use(requestLog).use(express.json());
  app.use((req, res) => handler(req, res));
  app.use(errorHandler);
  server = await startServer(app);
});
afterAll(() => server.close());

beforeEach(async () => {
  await resetDatabase();
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

async function request(nextHandler, path = '/api/test', options) {
  handler = nextHandler;
  const response = await fetch(`${server.url}${path}`, options);
  return { status: response.status, body: await response.json() };
}

async function readLog() {
  await vi.waitFor(() => expect(console.log).toHaveBeenCalledOnce());
  return {
    entry: JSON.parse(console.log.mock.calls[0][0]),
    output: JSON.stringify([console.log.mock.calls, console.error.mock.calls]),
  };
}

const INTERNAL_ERROR = { error: { code: 'INTERNAL_ERROR', message: '서버 오류가 발생했습니다.' } };

describe('AppError', () => {
  test('원칙 3.5 AppError를 응답으로 바꾼다', async () => {
    const plain = await request(() => {
      throw new AppError(404, 'NOT_FOUND', '대상을 찾을 수 없습니다.');
    });
    expect(plain).toEqual({
      status: 404,
      body: { error: { code: 'NOT_FOUND', message: '대상을 찾을 수 없습니다.' } },
    });

    const detailed = await request(async () => {
      throw new AppError(409, 'COMPLETION_RESET_REQUIRED', '확인이 필요합니다.', {
        fields: { startDate: '확인하세요.' },
        details: { completionCount: 2 },
      });
    });
    expect(detailed).toEqual({
      status: 409,
      body: {
        error: {
          code: 'COMPLETION_RESET_REQUIRED',
          message: '확인이 필요합니다.',
          fields: { startDate: '확인하세요.' },
          details: { completionCount: 2 },
        },
      },
    });
  });
});

describe('고유 제약', () => {
  test.each([
    {
      constraint: 'users_email_key',
      sql: () => [`INSERT INTO users (email, password_hash, name) VALUES ('minji@example.com', 'unused', '검증')`],
      code: 'EMAIL_ALREADY_REGISTERED',
      message: '이미 가입된 이메일입니다.',
      field: 'email',
    },
    {
      constraint: 'categories_owner_id_name_key',
      sql: ({ minji }) => [`INSERT INTO categories (owner_id, name) VALUES ($1, '업무')`, [minji.id]],
      code: 'CATEGORY_NAME_DUPLICATED',
      message: '이미 있는 카테고리 이름입니다.',
      field: 'name',
    },
    {
      constraint: 'share_requests_one_pending',
      sql: ({ minji, junho }) => [
        `INSERT INTO share_requests (requester_id, owner_id, message) VALUES ($1, $2, '첫 요청'), ($1, $2, '둘째 요청')`,
        [minji.id, junho.id],
      ],
      code: 'SHARE_REQUEST_ALREADY_PENDING',
      message: '이미 요청이 대기 중인 상대입니다.',
      field: 'ownerEmail',
    },
  ])('원칙 2.5 고유 제약 위반은 409이다: $constraint', async ({ sql, code, message, field }) => {
    const scenario = await seedScenario();
    const response = await request(() => pool.query(...sql(scenario)));
    expect(response).toEqual({ status: 409, body: { error: { code, message, fields: { [field]: message } } } });
  });
});

describe('500과 로그', () => {
  test('원칙 5.16 500 응답에 스택이 없고 로그에만 있다', async () => {
    const response = await request(() => {
      throw new Error('stack-marker');
    });
    expect(response).toEqual({ status: 500, body: INTERNAL_ERROR });
    const { entry } = await readLog();
    expect(entry).toMatchObject({ method: 'GET', path: '/api/test', status: 500, userId: null });
    expect(entry.stack).toContain('stack-marker');
    expect(entry.stack).toContain('error-handler.test.js');
  });

  test('원칙 5.16 로그에 사용자 ID가 있고, 500이 아니면 스택이 없다', async () => {
    await request((req, res) => {
      req.userId = 7;
      res.json({});
    });
    const { entry } = await readLog();
    expect(entry).toMatchObject({ status: 200, userId: 7 });
    expect(entry).not.toHaveProperty('stack');
  });

  test('원칙 5.16 pg 오류의 detail에 있는 이메일이 로그에 없다', async () => {
    let detail;
    const response = await request(async () => {
      try {
        await pool.query(
          `INSERT INTO users (email, password_hash, name) VALUES ('Email-Marker@example.com', 'unused', '검증')`,
        );
      } catch (error) {
        detail = error.detail;
        throw error;
      }
    });
    expect(detail).toContain('Email-Marker'); // 오류 객체에는 이메일이 들어 있다
    expect(response).toEqual({ status: 500, body: INTERNAL_ERROR });
    const { entry, output } = await readLog();
    expect(entry.stack).toContain('users_email_check');
    expect(output).not.toContain('Email-Marker');
  });

  test('원칙 5.16 pg 오류의 message에 있는 입력값이 로그에 없다', async () => {
    let message;
    await request(async () => {
      try {
        await pool.query('SELECT $1::integer', ['Email-Marker@example.com']);
      } catch (error) {
        message = error.message;
        throw error;
      }
    });
    expect(message).toContain('Email-Marker');
    const { entry, output } = await readLog();
    expect(entry.stack).toContain('22P02');
    expect(output).not.toContain('Email-Marker');
  });

  test('원칙 5.16 응답을 시작한 뒤의 오류는 커넥션을 끊고 입력값을 넘기지 않는다', async () => {
    await expect(
      request(async (req, res) => {
        res.write('{');
        await pool.query('SELECT $1::integer', ['Email-Marker@example.com']);
      }),
    ).rejects.toThrow();
    const { entry, output } = await readLog();
    expect(entry.stack).toContain('22P02');
    expect(output).not.toContain('Email-Marker');

    const next = vi.fn();
    errorHandler(new Error('Email-Marker'), {}, { headersSent: true, locals: {} }, next);
    expect(next.mock.calls[0][0].stack).not.toContain('Email-Marker');
  });

  test('원칙 5.16 로그에 본문, 쿠키, Authorization, 쿼리 문자열이 없다', async () => {
    let received;
    await request(
      (req) => {
        received = { body: req.body, cookie: req.headers.cookie, authorization: req.headers.authorization, url: req.url };
        throw new Error('실패');
      },
      '/api/test?q=query-marker',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: 'refreshToken=cookie-marker',
          Authorization: 'Bearer authorization-marker',
        },
        body: JSON.stringify({ password: 'body-marker' }),
      },
    );
    const { entry, output } = await readLog();
    expect(entry.path).toBe('/api/test');
    for (const marker of ['body-marker', 'cookie-marker', 'authorization-marker', 'query-marker']) {
      expect(JSON.stringify(received)).toContain(marker); // 서버까지 왔는데도 로그에는 없어야 한다
      expect(output).not.toContain(marker);
    }
  });
});
