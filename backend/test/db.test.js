import { beforeEach, describe, expect, test } from 'vitest';
import { Client } from 'pg';
import { config } from '../src/config.js';
import { pool, withTransaction } from '../src/db.js';
import { resetDatabase } from './setup.js';

beforeEach(resetDatabase);

const insertUser = (client, email) =>
  client.query(`INSERT INTO users (email, password_hash, name) VALUES ($1, 'unused', '검증')`, [email]);

// 풀은 방금 쓴 커넥션을 다시 주므로 커밋하지 않은 행도 보인다. 별도 커넥션으로 확인한다
async function userEmails() {
  const client = new Client({ connectionString: config.databaseUrl });
  await client.connect();
  try {
    const { rows } = await client.query('SELECT email FROM users ORDER BY id');
    return rows.map((row) => row.email);
  } finally {
    await client.end();
  }
}

describe('날짜', () => {
  test('NFR-07 테스트가 America/New_York에서 실행된다', () => {
    expect(new Date('2026-12-16T00:00:00Z').getHours()).toBe(19);
  });

  test('NFR-07 date가 같은 날짜 문자열로 나온다', async () => {
    const { rows } = await pool.query(`SELECT DATE '2026-12-16' AS date, NULL::date AS empty`);
    expect(rows[0]).toEqual({ date: '2026-12-16', empty: null });
  });
});

describe('withTransaction', () => {
  test('원칙 1.5 성공하면 저장하고 반환값을 돌려준다', async () => {
    const result = await withTransaction(async (client) => {
      await insertUser(client, 'first@example.com');
      return 'done';
    });
    expect(result).toBe('done');
    expect(await userEmails()).toEqual(['first@example.com']);
  });

  test('원칙 1.5 오류가 나면 앞의 변경이 남지 않는다', async () => {
    const error = new Error('중단');
    await expect(
      withTransaction(async (client) => {
        await insertUser(client, 'first@example.com');
        throw error;
      }),
    ).rejects.toBe(error);
    expect(await userEmails()).toEqual([]);
  });

  test('원칙 1.5 SQL 오류가 나도 앞의 변경이 남지 않고 원래 오류를 던진다', async () => {
    await expect(
      withTransaction(async (client) => {
        await insertUser(client, 'first@example.com');
        await insertUser(client, 'first@example.com');
      }),
    ).rejects.toMatchObject({ code: '23505', constraint: 'users_email_key' });
    expect(await userEmails()).toEqual([]);
  });

  test('원칙 1.5 커넥션이 끊겨 롤백하지 못해도 원래 오류를 던지고 풀을 계속 쓸 수 있다', async () => {
    const error = new Error('중단');
    await expect(
      withTransaction(async (client) => {
        await insertUser(client, 'first@example.com');
        const { rows } = await client.query('SELECT pg_backend_pid() AS pid');
        await pool.query('SELECT pg_terminate_backend($1)', [rows[0].pid]);
        await expect(client.query('SELECT 1')).rejects.toThrow();
        throw error;
      }),
    ).rejects.toBe(error);
    expect(await userEmails()).toEqual([]);
    await withTransaction((client) => insertUser(client, 'second@example.com'));
    expect(await userEmails()).toEqual(['second@example.com']);
  });
});
