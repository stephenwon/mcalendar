import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { config } from '../src/config.js';
import { callApi, NOT_FOUND, startServer } from './setup.js';

let server;

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(async () => {
  config.isProduction = false;
  await server.close();
  vi.restoreAllMocks();
});

test('원칙 5.9 개발 모드에서는 Swagger UI가 이 서버의 명세를 보여 준다', async () => {
  server = await startServer(createApp());
  const page = await fetch(`${server.url}/docs`);
  expect(page.status).toBe(200);
  expect(page.url).toBe(`${server.url}/docs/`);
  expect(await page.text()).toContain('id="swagger-ui"');
  expect((await fetch(`${server.url}/docs/swagger-ui-bundle.js`)).status).toBe(200);
  expect(await (await fetch(`${server.url}/docs/swagger-initializer.js`)).text()).toContain("url: '/docs/swagger.yaml'");
  expect(await (await fetch(`${server.url}/docs/swagger.yaml`)).text()).toBe(readFileSync('swagger.yaml', 'utf8'));
});

test('원칙 5.9 배포 환경에서는 Swagger UI와 명세가 없는 주소이다', async () => {
  config.isProduction = true;
  server = await startServer(createApp());
  for (const path of ['/docs', '/docs/', '/docs/swagger-initializer.js', '/docs/swagger.yaml']) {
    expect(await callApi(server.url, 'GET', path)).toMatchObject(NOT_FOUND);
  }
});
