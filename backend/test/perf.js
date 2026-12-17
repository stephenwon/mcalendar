// NFR-05 측정. 실행: node --env-file=.env test/perf.js
// setup.js가 접속 주소를 테스트 DB로 바꾸므로 가장 먼저 import한다
import { callApi, resetDatabase, signAccessToken, startServer } from './setup.js';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';

const USERS = 1000;
const REQUESTS = 500;
const CONCURRENCY = 10;
const LIMIT_MS = 1000;

// 사용자마다 카테고리 2개와 일정 10건(일반 4, 반복 6), 다른 10명의 '업무' 공유. 모두 10,000건
async function seed() {
  await pool.query(
    `INSERT INTO users (email, password_hash, name)
     SELECT 'user' || n || '@example.com', 'unused', '사용자 ' || n FROM generate_series(1, $1::int) n`,
    [USERS],
  );
  await pool.query(
    `INSERT INTO categories (owner_id, name, is_default)
     SELECT u.id, c.name, c.is_default FROM users u CROSS JOIN (VALUES ('기본', true), ('업무', false)) c (name, is_default)`,
  );
  await pool.query(
    `INSERT INTO schedules (category_id, title, start_date, end_date, start_time, end_time, recurrence, recurrence_day)
     SELECT c.id, '일정 ' || k.n, d.start_date, d.start_date, k.start_time::time, k.end_time::time, k.recurrence,
            CASE WHEN k.recurrence = 'monthly' THEN extract(day FROM d.start_date) END
     FROM categories c
     CROSS JOIN (VALUES (1, '09:00', '10:00', 'none'), (2, NULL, NULL, 'none'), (3, '19:00', '20:00', 'daily'),
                        (4, '14:00', '15:00', 'weekly'), (5, NULL, NULL, 'monthly')) k (n, start_time, end_time, recurrence)
     CROSS JOIN LATERAL (SELECT DATE '2026-01-01' + (c.id * 7 + k.n * 31) % 350 AS start_date) d`,
  );
  await pool.query(
    `INSERT INTO completions SELECT s.id, n FROM schedules s CROSS JOIN generate_series(1, 20) n WHERE s.recurrence <> 'none'`,
  );
  await pool.query(
    `INSERT INTO share_requests (requester_id, owner_id, message, status)
     SELECT u.id, (u.id - 1 + n) % $1::int + 1, '요청', 'approved' FROM users u CROSS JOIN generate_series(1, 10) n`,
    [USERS],
  );
  await pool.query(
    `INSERT INTO shares (share_request_id, category_id)
     SELECT r.id, c.id FROM share_requests r JOIN categories c ON c.owner_id = r.owner_id AND NOT c.is_default`,
  );
  await pool.query('ANALYZE users, categories, schedules, completions, share_requests, shares');
  const { rows } = await pool.query('SELECT count(*)::int AS count FROM schedules');
  if (rows[0].count !== 10_000) throw new Error(`일정이 ${rows[0].count}건입니다.`);
}

async function measureP95(url, path, tokens) {
  const durations = [];
  let next = 0;
  const work = async () => {
    while (next < REQUESTS) {
      const token = tokens[next % tokens.length];
      next += 1;
      const startedAt = performance.now();
      const { status, body } = await callApi(url, 'GET', path, { token });
      durations.push(performance.now() - startedAt);
      if (status !== 200 || body.schedules.length === 0) throw new Error(`${path}의 응답이 올바르지 않습니다: ${status}`);
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, work));
  durations.sort((a, b) => a - b);
  return durations[Math.ceil(durations.length * 0.95) - 1];
}

const server = await startServer(createApp({ now: () => '2026-12-16T10:00' }));
console.log = () => {}; // 요청 로그가 측정 결과를 가리지 않게 한다
try {
  await resetDatabase();
  await seed();
  const tokens = await Promise.all(Array.from({ length: 100 }, (_, index) => signAccessToken(index * 10 + 1)));
  for (const [name, path] of [
    ['목록', '/api/schedules'],
    ['캘린더 42일', '/api/schedules/calendar?startDate=2026-11-29&endDate=2027-01-09'],
  ]) {
    const p95 = await measureP95(server.url, path, tokens);
    console.info(`${name}: p95 ${p95.toFixed(1)}ms (동시 ${CONCURRENCY}건, ${REQUESTS}회)`);
    if (p95 > LIMIT_MS) process.exitCode = 1;
  }
} finally {
  await server.close();
  await resetDatabase();
  await pool.end();
}
