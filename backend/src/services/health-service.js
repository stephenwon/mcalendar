import { pool } from '../db.js';
import { logEvent } from '../log.js';

const TIMEOUT_MS = 3000;

// 커넥션을 얻은 뒤부터 재야 접속과 대기 시간이 섞이지 않는다
async function measureDatabaseLatency() {
  const client = await pool.connect();
  try {
    const startedAt = performance.now();
    await client.query('SELECT 1');
    return Number((performance.now() - startedAt).toFixed(2));
  } finally {
    client.release();
  }
}

// 커넥션을 기다리는 시간에는 기본 제한이 없으므로 DB가 응답하지 않아도 제때 끝나게 한다
async function checkDatabase() {
  let timer;
  const timeout = new Promise((_resolve, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error('시간 초과'), { code: 'TIMEOUT' })), TIMEOUT_MS);
  });
  try {
    return { status: 'ok', latencyMs: await Promise.race([measureDatabaseLatency(), timeout]) };
  } catch (error) {
    // 오류 메시지에는 접속 주소나 계정이 들어갈 수 있어 코드만 남긴다
    logEvent('health_check_failed', { dependency: 'database', code: error.code ?? null });
    return { status: 'error', latencyMs: null };
  } finally {
    clearTimeout(timer);
  }
}

// 외부 API를 쓰게 되면 checks에 더한다
export async function checkHealth() {
  const checks = { database: await checkDatabase() };
  const healthy = Object.values(checks).every(({ status }) => status === 'ok');
  return { status: healthy ? 'ok' : 'error', checks };
}
