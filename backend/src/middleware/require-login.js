import { verifyAccessToken } from '../services/auth-service.js';

export async function requireLogin(req, res, next) {
  const token = req.headers.authorization?.match(/^Bearer (\S+)$/i)?.[1];
  req.userId = await verifyAccessToken(token);
  next();
}
