import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { jwtVerify, SignJWT } from 'jose';
import { config } from '../config.js';
import { pool, withTransaction } from '../db.js';
import { parseLogin, parseSignup } from '../domain/validation.js';
import { AppError } from '../errors.js';
import { logEvent } from '../log.js';

const scryptAsync = promisify(scrypt);
const HASH_BYTES = 64;
// 없는 이메일도 같은 계산을 해 응답 시간으로 가입 여부가 드러나지 않게 한다
const DUMMY_PASSWORD_HASH = `${'00'.repeat(16)}:${'00'.repeat(HASH_BYTES)}`;

const unauthenticated = () => new AppError(401, 'UNAUTHENTICATED', '로그인이 필요합니다.');
const jwtKey = () => new TextEncoder().encode(config.jwtSecret);
const hashToken = (token) => createHash('sha256').update(token).digest();
const derivePasswordKey = (password, salt) => scryptAsync(password, salt, HASH_BYTES, { N: 16384, r: 8, p: 5 });

async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await derivePasswordKey(password, salt);
  return `${salt.toString('hex')}:${key.toString('hex')}`;
}

async function verifyPassword(password, passwordHash) {
  const [salt, key] = passwordHash.split(':').map((part) => Buffer.from(part, 'hex'));
  return timingSafeEqual(await derivePasswordKey(password, salt), key);
}

// 원칙 5.5
function signAccessToken(userId) {
  return new SignJWT({})
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(String(userId))
    .setIssuedAt()
    .setExpirationTime(`${config.accessTokenTtlMinutes}m`)
    .sign(jwtKey());
}

// BR-02
export async function signup(body) {
  const { email, password, name } = parseSignup(body);
  const passwordHash = await hashPassword(password);
  const { user, defaultCategoryId } = await withTransaction(async (client) => {
    const users = await client.query(
      'INSERT INTO users (email, password_hash, name) VALUES ($1, $2, $3) RETURNING id, email, name',
      [email, passwordHash, name],
    );
    const categories = await client.query(
      `INSERT INTO categories (owner_id, name, is_default) VALUES ($1, '기본', true) RETURNING id`,
      [users.rows[0].id],
    );
    return { user: users.rows[0], defaultCategoryId: categories.rows[0].id };
  });
  logEvent('user_signed_up', { userId: user.id, defaultCategoryId });
  return user;
}

export async function login(body) {
  const { email, password } = parseLogin(body);
  const { rows: [user] } = await pool.query(
    'SELECT id, password_hash AS "passwordHash" FROM users WHERE email = $1',
    [email],
  );
  const matches = await verifyPassword(password, user?.passwordHash ?? DUMMY_PASSWORD_HASH);
  if (!user || !matches) {
    logEvent('login_failed', { userId: user?.id ?? null });
    throw new AppError(401, 'INVALID_CREDENTIALS', '이메일 또는 비밀번호가 올바르지 않습니다.');
  }

  const accessToken = await signAccessToken(user.id);
  const refreshToken = randomBytes(32).toString('base64url');
  // 만료된 토큰은 그 사용자가 로그인할 때 지운다 (T-03)
  await pool.query(
    `WITH expired AS (DELETE FROM refresh_tokens WHERE user_id = $2 AND expires_at <= now())
     INSERT INTO refresh_tokens (token_hash, user_id, expires_at)
     VALUES ($1, $2, now() + make_interval(days => $3))`,
    [hashToken(refreshToken), user.id, config.refreshTokenTtlDays],
  );
  logEvent('login_succeeded', { userId: user.id });
  return { accessToken, refreshToken };
}

export async function refreshAccessToken(refreshToken) {
  if (!refreshToken) throw unauthenticated();
  const { rows: [row] } = await pool.query(
    'SELECT user_id AS "userId" FROM refresh_tokens WHERE token_hash = $1 AND expires_at > now()',
    [hashToken(refreshToken)],
  );
  if (!row) throw unauthenticated();
  const accessToken = await signAccessToken(row.userId);
  logEvent('access_refreshed', { userId: row.userId });
  return { accessToken };
}

export async function logout(refreshToken) {
  if (!refreshToken) return;
  const { rows: [row] } = await pool.query(
    'DELETE FROM refresh_tokens WHERE token_hash = $1 RETURNING user_id AS "userId"',
    [hashToken(refreshToken)],
  );
  if (row) logEvent('logged_out', { userId: row.userId });
}

export async function verifyAccessToken(token) {
  try {
    const { payload } = await jwtVerify(token, jwtKey(), { algorithms: ['HS256'] });
    return Number(payload.sub);
  } catch {
    throw unauthenticated();
  }
}

export async function getMe(userId) {
  const { rows: [user] } = await pool.query('SELECT id, email, name FROM users WHERE id = $1', [userId]);
  if (!user) throw unauthenticated();
  return user;
}
