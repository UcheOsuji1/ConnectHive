import { defineConfig } from '@playwright/test';

// Discovery Engine browser tests. Starts ONLY the Vite client; every /api/*
// call is answered by tests/discovery-engine/mockApi.js inside the browser.
// The backend is never started, so no database (dev or production) is used.
// Run: npx playwright test -c tests/discovery-engine/playwright.discovery.config.js
export default defineConfig({
  testDir: '.',
  testMatch: /.*\.e2e\.spec\.js/,
  fullyParallel: true,
  workers: 2,
  retries: 0,
  timeout: 60_000,
  reporter: [['list']],
  use: { baseURL: 'http://localhost:5173', viewport: { width: 1440, height: 900 } },
  webServer: {
    command: 'npx vite --port 5173 --strictPort',
    cwd: '../..',
    url: 'http://localhost:5173',
    reuseExistingServer: true,
    timeout: 30_000,
  },
});
