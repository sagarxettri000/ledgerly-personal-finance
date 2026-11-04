import { defineConfig } from "@playwright/test";

const PORT = 3100;
const DATABASE_PATH = `./data/e2e-pglite-${process.pid}`;

/**
 * Browser tests run against a real Next.js server and a dedicated PGlite database.
 * Local runs use the installed Chrome; CI installs Playwright Chromium.
 */
export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 180_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    channel: process.env.CI ? undefined : "chrome",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: {
    // A production server avoids dev-mode route compilation during the journey.
    command: `npm run db:migrate && npm run build && npx next start -p ${PORT}`,
    url: `http://127.0.0.1:${PORT}/api/health`,
    reuseExistingServer: false,
    timeout: 300_000,
    env: {
      DATABASE_PATH,
      UPLOAD_DIR: "./data/e2e-uploads",
      DEV_SHOW_AUTH_LINKS: "0",
    },
  },
});
