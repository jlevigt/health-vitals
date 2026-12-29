import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, devices } from "@playwright/test";

const repoRoot = fileURLToPath(new URL("../..", import.meta.url));
const externalBaseUrl = process.env.PLAYWRIGHT_BASE_URL?.trim();
const localPreviewUrl = "http://127.0.0.1:4173";
const baseURL = externalBaseUrl || localPreviewUrl;

export default defineConfig({
  testDir: path.join(repoRoot, "tests/e2e"),
  testMatch: "**/*.spec.ts",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : undefined,
  timeout: 30_000,
  expect: {
    timeout: 10_000,
  },
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL,
    trace: "on-first-retry",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: externalBaseUrl
    ? undefined
    : {
        command:
          "bun run vite build --mode mock && bun run vite preview --host 127.0.0.1 --port 4173 --strictPort",
        cwd: path.join(repoRoot, "apps/web"),
        url: localPreviewUrl,
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
        env: {
          VITE_MOCK: "true",
          VITE_API_URL: "http://localhost:3000",
        },
      },
});
