import { defineConfig } from "@playwright/test";

const port = 3100;

export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: `http://localhost:${port}`,
    // Set PW_CHROMIUM_PATH to reuse a system Chromium instead of the Playwright download.
    launchOptions: process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {}
  },
  webServer: {
    // Runs against the production build with no AI key, so tests never call a model.
    command: `npm run start -- -p ${port}`,
    url: `http://localhost:${port}`,
    reuseExistingServer: !process.env.CI,
    // E2E_DATABASE_URL points at a database seeded by pipeline/scripts/seed_fixture.py.
    // Without it the app runs with no database and the tests check the "not connected" state.
    env: { OPENROUTER_API_KEY: "", OPENROUTER_MODEL: "", DATABASE_URL: process.env.E2E_DATABASE_URL ?? "" }
  }
});
