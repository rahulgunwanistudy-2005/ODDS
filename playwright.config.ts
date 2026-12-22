import { defineConfig } from '@playwright/test';
const url = 'http://127.0.0.1:' + (process.env.ODDS_UI_PORT ?? 5187);
export default defineConfig({
  testDir: './static/test', use: { baseURL: url, viewport: { width: 1240, height: 920 } },
  webServer: { command: 'npm run dev', url, reuseExistingServer: !process.env.CI },
  outputDir: 'test-results', workers: 2,
});
