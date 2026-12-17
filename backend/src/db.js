import { Pool, types } from 'pg';
import { config } from './config.js';

// 기본 동작은 서버 시간대의 Date로 바꿔 날짜가 밀릴 수 있다 (원칙 3.3)
types.setTypeParser(types.builtins.DATE, (value) => value);

export const pool = new Pool({ connectionString: config.databaseUrl });
pool.on('error', (error) => console.error(error.stack));
// 빌려 간 커넥션이 끊겨도 프로세스가 죽지 않게 한다. 진행 중인 쿼리는 따로 거부된다
pool.on('connect', (client) => client.on('error', () => {}));

export async function withTransaction(callback) {
  const client = await pool.connect();
  let rollbackError;
  try {
    await client.query('BEGIN');
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch((e) => { rollbackError = e; });
    throw error;
  } finally {
    client.release(rollbackError); // 롤백하지 못한 커넥션은 버린다
  }
}
