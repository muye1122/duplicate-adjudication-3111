import { defineConfig } from '@playwright/test';

const port = Number(process.env.PORT || 4188);

export default defineConfig({
  testDir: './tests',
  testMatch: 'flow.spec.js',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    channel: 'msedge',
    headless: true,
    baseURL: `http://127.0.0.1:${port}`,
    trace: 'off',
    screenshot: 'off',
    video: 'off',
  },
  webServer: {
    command: 'node server.js',
    url: `http://127.0.0.1:${port}/api/health`,
    reuseExistingServer: true,
    timeout: 30000,
    env: {
      PORT: String(port),
      NODE_ENV: 'test',
    },
  },
});
