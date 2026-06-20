import { defineConfig, devices } from '@playwright/test';

// E2E runs against the REAL backend + real dev MongoDB (whatever
// threadhive-backend/.env MONGODB_URI points at). Dev data is disposable;
// `cd ../threadhive-backend && npm run populate` resets it.
export default defineConfig({
  testDir: './e2e',
  timeout: 30000,
  fullyParallel: false,
  use: {
    baseURL: 'http://localhost:5173',
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  // Boot both servers, reusing anything already running.
  webServer: [
    {
      command: 'npm start',
      cwd: '../threadhive-backend',
      port: 5050,
      timeout: 60000,
      reuseExistingServer: true,
    },
    {
      command: 'npm run dev',
      port: 5173,
      timeout: 60000,
      reuseExistingServer: true,
    },
  ],
});
