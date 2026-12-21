import { defineConfig, devices } from '@playwright/test';

/** Runs against a started stack holding the demo data. Start the API with NODE_ENV=test, or the sign-in limit stops the suite. */
export default defineConfig({
  testDir: 'e2e', fullyParallel: false, workers: 4, timeout: 40_000, expect: { timeout: 8_000 }, retries: 0, forbidOnly: !!process.env.CI, reporter: [['list']],
  use: { baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:3000', screenshot: 'only-on-failure', ...devices['Desktop Chrome'] },
});
