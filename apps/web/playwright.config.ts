import { defineConfig, devices } from '@playwright/test';

const PORT = 3100;

/**
 * E2E tests run against a production build (`next build && next start`) on a
 * separate port, so they never collide with a developer's `next dev` on 3000.
 * Backend HTTP/WebSocket traffic is mocked per test (see e2e/fixtures.ts);
 * real-backend behaviour is covered by the manual test checklist.
 */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'desktop-chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile-chromium', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    command: `npm run build && npm run start -- --port ${PORT}`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 240_000,
  },
});
