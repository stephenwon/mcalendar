// 오류 메시지에는 변수 이름과 조건만 넣는다. 값에는 비밀번호가 있을 수 있다
function assertEnv(valid, message) {
  if (!valid) throw new Error(message);
}

function parsePositiveInteger(name, value) {
  assertEnv(/^[1-9]\d*$/.test(value), `${name}은(는) 1 이상의 정수여야 합니다.`);
  return Number(value);
}

export function parseConfig(env) {
  const isProduction = env.NODE_ENV === 'production';

  // new URL의 오류에는 원문이 들어가므로 canParse로 먼저 확인한다
  const databaseUrl = env.DATABASE_URL;
  assertEnv(
    URL.canParse(databaseUrl) && ['postgres:', 'postgresql:'].includes(new URL(databaseUrl).protocol),
    'DATABASE_URL은 PostgreSQL 접속 주소여야 합니다.',
  );

  const jwtSecret = env.JWT_SECRET || '';
  assertEnv(Buffer.byteLength(jwtSecret) >= 32, 'JWT_SECRET은 32바이트 이상이어야 합니다.');

  const corsOrigin = env.CORS_ORIGIN || 'http://localhost:5173';
  assertEnv(
    URL.canParse(corsOrigin)
      && ['http:', 'https:'].includes(new URL(corsOrigin).protocol)
      && new URL(corsOrigin).origin === corsOrigin,
    'CORS_ORIGIN은 경로와 끝의 / 없이 쓴 주소 하나여야 합니다.',
  );
  assertEnv(
    !isProduction || corsOrigin.startsWith('https://'),
    'CORS_ORIGIN은 배포 환경에서 https://로 시작해야 합니다.',
  );

  const port = parsePositiveInteger('PORT', env.PORT || '3000');
  assertEnv(port <= 65535, 'PORT는 65535 이하여야 합니다.');

  return {
    databaseUrl,
    jwtSecret,
    accessTokenTtlMinutes: parsePositiveInteger('ACCESS_TOKEN_TTL_MINUTES', env.ACCESS_TOKEN_TTL_MINUTES || '15'),
    refreshTokenTtlDays: parsePositiveInteger('REFRESH_TOKEN_TTL_DAYS', env.REFRESH_TOKEN_TTL_DAYS || '30'),
    corsOrigin,
    port,
    isProduction,
  };
}

export const config = parseConfig(process.env);
