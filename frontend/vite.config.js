import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// 워커를 시작하기 전에 정해야 모든 테스트에 적용된다 (원칙 4.6)
process.env.TZ = 'America/New_York';

export default defineConfig({
  plugins: [react()],
  // 포트가 바뀌면 백엔드의 CORS_ORIGIN과 달라져 모든 요청이 막힌다
  server: { port: 5173, strictPort: true },
  test: {
    environment: 'jsdom',
    setupFiles: ['./test/setup.js'],
    env: { VITE_API_BASE_URL: 'http://localhost:3000' },
    coverage: { include: ['src/**/*.{js,jsx}'], thresholds: { lines: 90 } },
  },
});
