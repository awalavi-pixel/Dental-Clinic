import { defineConfig, devices } from "@playwright/test";
import { BASE_URL } from "./e2e/support/settings";

/** Browser tests of the everyday workflows, on a production build with its own database. See the README (Tests). */
export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  workers: 3,
  timeout: 60_000,
  reporter: "list",
  use: { baseURL: BASE_URL, locale: "en-GB", actionTimeout: 10_000 },
  projects: [
    { name: "setup", testMatch: "*.setup.ts" },
    { name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 900 } }, dependencies: ["setup"] },
  ],
  webServer: {
    command: "node --import tsx e2e/support/server.ts",
    url: `${BASE_URL}/login`,
    timeout: 180_000,
    gracefulShutdown: { signal: "SIGTERM", timeout: 15_000 },
  },
});
