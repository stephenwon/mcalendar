import { Router } from 'express';
import { config } from '../config.js';
import { getMe, login, logout, refreshAccessToken, signup } from '../services/auth-service.js';

const DAY_MS = 24 * 60 * 60 * 1000;

// 토큰이 base64url이라 디코딩이 필요 없다
const readRefreshToken = (req) => req.headers.cookie?.match(/(?:^|;\s*)refreshToken=([^;]*)/)?.[1];

function setRefreshCookie(res, token, maxAge) {
  res.cookie('refreshToken', token, {
    httpOnly: true,
    sameSite: 'strict',
    path: '/api/auth',
    secure: config.isProduction,
    maxAge,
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
