import { defineConfig, devices } from '@playwright/test';

const CI = !!process.env.CI;

export default defineConfig({
  testDir: './e2e',
  // 90s: первый (desktop) проект идёт по холодному vite-кэшу трансформаций —
  // 60s не хватало на первичную загрузку хаба под параллельной нагрузкой воркеров.
  timeout: 90000,
  retries: 1,
  reporter: CI ? [['html', { open: 'never' }], ['line']] : [['list']],
  use: {
    baseURL: 'http://127.0.0.1:5173',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  webServer: [
    {
      command: 'npm run dev -- --host 127.0.0.1 --port 5173',
      url: 'http://127.0.0.1:5173',
      reuseExistingServer: !CI,
      timeout: 120000,
      cwd: '.',
    },
    {
      command: 'node server.js',
      url: 'http://127.0.0.1:3001/api/health',
      reuseExistingServer: !CI,
      timeout: 120000,
      cwd: '../backend',
      env: { AUTH_ALLOW_GUEST: '1' },
    },
  ],
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
    { name: 'android', use: { ...devices['Pixel 5'], viewport: { width: 390, height: 844 } } },
    { name: 'iphone', use: { ...devices['iPhone 12'], viewport: { width: 390, height: 844 } } },
    { name: 'small', use: { ...devices['Pixel 5'], viewport: { width: 360, height: 800 } } },
  ],
});
