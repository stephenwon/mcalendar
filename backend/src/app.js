import cors from 'cors';
import express from 'express';
import { config } from './config.js';
import { currentKst } from './domain/local-time.js';
import { notFound } from './errors.js';
import { checkOrigin } from './middleware/check-origin.js';
import { errorHandler } from './middleware/error-handler.js';
import { requestLog } from './middleware/request-log.js';
import { requireLogin } from './middleware/require-login.js';
import { authRoutes, publicAuthRoutes } from './routes/auth-routes.js';
import { categoryRoutes } from './routes/category-routes.js';
import { createDocsRoutes } from './routes/docs-routes.js';
import { healthRoutes } from './routes/health-routes.js';
import { createScheduleRoutes } from './routes/schedule-routes.js';
import { shareRoutes } from './routes/share-routes.js';

export function createApp({ now = currentKst } = {}) {
  const app = express();
  app.use(requestLog);
  // 문자열로 주면 다른 Origin의 응답에도 허용 헤더가 붙으므로 배열로 준다 (원칙 5.3)
  app.use(cors({ origin: [config.corsOrigin], credentials: true }));
  app.use(express.json());
  app.use('/health', healthRoutes);
  if (!config.isProduction) app.use('/docs', createDocsRoutes());
  app.post(['/api/auth/refresh', '/api/auth/logout'], checkOrigin);
  app.use('/api/auth', publicAuthRoutes);
  // 여기부터 모든 /api 라우트는 로그인이 필요하다 (원칙 5.9)
  app.use('/api', requireLogin);
  app.use('/api/auth', authRoutes);
  app.use('/api/categories', categoryRoutes);
  app.use('/api/schedules', createScheduleRoutes({ now }));
  app.use('/api', shareRoutes);
  app.use(() => {
    throw notFound();
  });
  app.use(errorHandler);
  return app;
}

// Vercel은 이 파일을 진입점으로 찾아 기본 내보내기를 요청 처리 함수로 쓴다. 로컬은 server.js가 listen한다
export default createApp();
