import { Router } from 'express';
import { config } from '../config.js';
import { getMe, login, logout, refreshAccessToken, signup } from '../services/auth-service.js';

const DAY_MS = 24 * 60 * 60 * 1000;

// 토큰이 base64url이라 디코딩이 필요 없다
const readRefreshToken = (req) => req.headers.cookie?.match(/(?:^|;\s*)refreshToken=([^;]*)/)?.[1];

// 배포 환경은 화면과 API가 서로 다른 사이트(*.vercel.app)라 Strict면 쿠키가 전송되지 않는다.
// None은 Secure가 필요하고, Partitioned는 서드파티 쿠키를 막는 브라우저에서도 화면 사이트 안에서만 쓰게 한다.
// CSRF는 check-origin.js가 막는다 (원칙 5.4, 5.8)
function setRefreshCookie(res, token, maxAge) {
  res.cookie('refreshToken', token, {
    httpOnly: true,
    path: '/api/auth',
    maxAge,
    ...(config.isProduction
      ? { sameSite: 'none', secure: true, partitioned: true }
      : { sameSite: 'strict', secure: false }),
  });
}

// 로그인 확인보다 앞에 두는 라우트 (원칙 5.9)
export const publicAuthRoutes = Router();

publicAuthRoutes.post('/signup', async (req, res) => {
  res.status(201).json(await signup(req.body));
});

publicAuthRoutes.post('/login', async (req, res) => {
  const { accessToken, refreshToken } = await login(req.body);
  setRefreshCookie(res, refreshToken, config.refreshTokenTtlDays * DAY_MS);
  res.json({ accessToken });
});

publicAuthRoutes.post('/refresh', async (req, res) => {
  res.json(await refreshAccessToken(readRefreshToken(req)));
});

publicAuthRoutes.post('/logout', async (req, res) => {
  await logout(readRefreshToken(req));
  setRefreshCookie(res, '', 0);
  res.status(204).end();
});

export const authRoutes = Router();

authRoutes.get('/me', async (req, res) => {
  res.json(await getMe(req.userId));
});
