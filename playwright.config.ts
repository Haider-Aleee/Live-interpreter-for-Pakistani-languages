import { defineConfig, devices } from "@playwright/test";

const PORT = 3100;

/**
 * Browser tests run against `next dev` with BACKEND=memory: in-memory data, a
 * fake host sign-in and a fake LiveKit, so they need no accounts or keys.
 */
export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
  },
  projects: [
    { name: "phone-360", use: { ...devices["Pixel 5"], viewport: { width: 360, height: 760 } } },
    { name: "laptop", use: { ...devices["Desktop Chrome"] } },
  ],
  webServer: {
    command: `pnpm exec next dev -p ${PORT}`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
    env: {
      BACKEND: "memory",
      NEXT_PUBLIC_ENABLE_PUNJABI: "false",
      GUEST_SESSION_SECRET: "e2e-guest-secret",
      INTERNAL_API_SECRET: "e2e-internal-secret",
    },
  },
});
