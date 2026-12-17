import { existsSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

// 워커를 시작하기 전에 정해야 모든 테스트에 적용된다 (원칙 4.6)
process.env.TZ = 'America/New_York';
// 이미 있는 환경 변수는 덮어쓰지 않는다
if (existsSync('.env')) process.loadEnvFile('.env');

export default defineConfig({
  test: {
    setupFiles: ['./test/setup.js'],
    fileParallelism: false, // 모든 파일이 DB 하나를 함께 쓴다
    coverage: { include: ['src/**/*.js'], thresholds: { lines: 90 } },
  },
});
