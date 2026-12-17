import { createRequire } from 'node:module';
import { join } from 'node:path';
import express, { Router } from 'express';

const BACKEND_DIR = join(import.meta.dirname, '../..');
const INITIALIZER = `window.onload = () => {
  SwaggerUIBundle({ url: '/docs/swagger.yaml', dom_id: '#swagger-ui', validatorUrl: null });
};`;

// 개발 모드에서만 호출한다. swagger-ui-dist는 배포 환경에 설치하지 않으므로 함수 안에서 불러온다 (원칙 5.9)
export function createDocsRoutes() {
  const swaggerUiDir = createRequire(import.meta.url)('swagger-ui-dist/absolute-path.js')();
  const router = Router();
  router.get('/swagger.yaml', (req, res) => res.sendFile('swagger.yaml', { root: BACKEND_DIR }));
  // 패키지의 기본 파일은 예제 명세를 가리키므로 대신 응답한다
  router.get('/swagger-initializer.js', (req, res) => res.type('js').send(INITIALIZER));
  router.use(express.static(swaggerUiDir));
  return router;
}
