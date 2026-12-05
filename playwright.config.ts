import { defineConfig, devices } from "@playwright/test";

const env = (port: number, demo: boolean) => ({
  DATABASE_URL: process.env.DATABASE_URL ?? "postgres://siteflow:siteflow@localhost:5433/siteflow",
  APP_URL: `http://localhost:${port}`,
  DEMO_MODE: String(demo),
  SESSION_SECRET: "end-to-end-test-secret-0123456789abcdef",
  DEMO_WORKSPACES_PER_HOUR: "1000",
  CRON_SECRET: "e2e-cron-secret",
  LOCAL_STORAGE_DIR: ".data/e2e-storage",
  AI_PROVIDER: "none",
  EMAIL_PROVIDER: "console",
});
// E2E_URL runs the tests against an address that is already up, such as the live one, with more patience.
const live = process.env.E2E_URL;
export default defineConfig({
  testDir: "tests/e2e",
  timeout: live ? 300_000 : 90_000,
  expect: { timeout: live ? 45_000 : 12_000 },
  workers: 3,
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"]],
  use: { baseURL: live ?? "http://localhost:3100", trace: "retain-on-failure", contextOptions: { reducedMotion: "reduce" } },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } }],
  // Run "npm run build" first. The second server proves that an installation outside demo mode stays closed.
  webServer: live ? undefined : [
    { command: "npx next start -p 3100", url: "http://localhost:3100/api/health", env: env(3100, true) },
    { command: "npx next start -p 3101", url: "http://localhost:3101/api/health", env: env(3101, false) },
  ],
});
