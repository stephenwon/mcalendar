import { config } from '../config.js';
import { AppError } from '../errors.js';

// 쿠키로 인증하는 API의 CSRF를 막는다. Origin이 없는 HTTP 클라이언트는 받는다 (원칙 5.8)
export function checkOrigin(req, res, next) {
  const { origin } = req.headers;
  if (origin !== undefined && origin !== config.corsOrigin) {
    throw new AppError(403, 'ORIGIN_NOT_ALLOWED', '허용하지 않은 주소에서 보낸 요청입니다.');
  }
  next();
}
