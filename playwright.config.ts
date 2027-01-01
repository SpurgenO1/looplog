import { defineConfig, devices } from "@playwright/test";

const PORT = 3100;

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  timeout: 60_000, // many tests share one computer, and some go through a whole day of work
  expect: { timeout: 10_000 },
  // Uses the Chrome already on this computer, so nothing extra is downloaded.
  use: { baseURL: `http://127.0.0.1:${PORT}`, channel: "chrome" },
  projects: [
    { name: "small phone", use: { ...devices["Pixel 7"], viewport: { width: 360, height: 640 } } },
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
  ],
  // Tests the production build. Run "npm run build" first.
  // It uses its own database, which is removed at the end.
  webServer: { command: `node tests/e2e/server.mjs ${PORT}`, url: `http://127.0.0.1:${PORT}/api/health`, reuseExistingServer: false },
  globalTeardown: "./tests/e2e/teardown.ts",
});
