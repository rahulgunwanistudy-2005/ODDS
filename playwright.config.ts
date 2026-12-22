import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './static/test', use: { baseURL: 'http://127.0.0.1:5173', viewport: { width: 1240, height: 920 } },
  webServer: { command: 'npm run dev', url: 'http://127.0.0.1:5173', reuseExistingServer: !process.env.CI },
  outputDir: 'test-results', workers: 2,
});
