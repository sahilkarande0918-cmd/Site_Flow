import path from "node:path";
import { defineConfig } from "vitest/config";

const url = process.env.TEST_DATABASE_URL ?? "postgres://siteflow:siteflow@localhost:5433/siteflow_test";
export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname) } },
  test: {
    include: ["tests/unit/**/*.test.ts"],
    globalSetup: "./tests/unit/global-setup.ts",
    fileParallelism: false, // the files share one PostgreSQL database
    testTimeout: 30_000,
    hookTimeout: 60_000,
    env: {
      DATABASE_URL: url,
      DEMO_MODE: "true",
      LOCAL_STORAGE_DIR: ".data/test-storage",
      CRON_SECRET: "test-cron-secret",
      AI_PROVIDER: "none",
      EMAIL_PROVIDER: "console",
      APP_URL: "http://localhost:3000",
    },
  },
});
