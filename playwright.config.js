/**
 * End-to-end tests in a real browser against the production build of the web app and the real API
 * (in-memory database, synthetic data). Run with `npm run test:e2e` (builds the client first).
 * One worker: the tests share one backend and reset its database between scenarios.
 */
import { defineConfig, devices } from '@playwright/test';

const WEB_PORT = 5310;

export default defineConfig({
  testDir: './e2e/tests',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  // On GitHub Actions the 'github' reporter also turns each failure into an annotation on the run.
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }], ...(process.env.GITHUB_ACTIONS ? [['github']] : [])],
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] }, testIgnore: /\.mobile\.spec\.js$/ },
    { name: 'mobile', use: { ...devices['Pixel 7'] }, testMatch: /\.mobile\.spec\.js$/ },
  ],
  webServer: [
    {
      command: 'node e2e/support/server.mjs',
      url: 'http://127.0.0.1:4311/health',
      timeout: 120_000,
      reuseExistingServer: false,
      stdout: 'pipe',
    },
    {
      command: `npx vite preview --port ${WEB_PORT} --strictPort`,
      cwd: './client',
      env: { VITE_API_PROXY: 'http://127.0.0.1:4310' },
      url: `http://localhost:${WEB_PORT}`,
      timeout: 60_000,
      reuseExistingServer: false,
    },
  ],
});
