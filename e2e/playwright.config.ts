import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests run against the real Worker (API + built web app) on one origin,
 * exactly like production. CI builds the web app first.
 */
export default defineConfig({
  testDir: ".",
  timeout: 30_000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: "http://127.0.0.1:8788",
    ...devices["Pixel 7"],
    trace: "retain-on-failure",
    launchOptions: process.env.PW_CHROME_PATH ? { executablePath: process.env.PW_CHROME_PATH } : {},
  },
  webServer: {
    command:
      "npx wrangler d1 migrations apply AUTH_DB --local --persist-to .wrangler/e2e-state && " +
      "npx wrangler d1 migrations apply PEOPLE_DB --local --persist-to .wrangler/e2e-state && " +
      "npx wrangler d1 migrations apply GARAGE_DB --local --persist-to .wrangler/e2e-state && " +
      "npx wrangler d1 migrations apply MARKET_DB --local --persist-to .wrangler/e2e-state && " +
      "npx wrangler d1 migrations apply POSTS_DB --local --persist-to .wrangler/e2e-state && " +
      "npx wrangler d1 migrations apply ANALYTICS_DB --local --persist-to .wrangler/e2e-state && " +
      "npx wrangler d1 migrations apply CHATS_DB --local --persist-to .wrangler/e2e-state && " +
      "npx wrangler d1 migrations apply GROUPS_DB --local --persist-to .wrangler/e2e-state && " +
      "npx wrangler d1 migrations apply ALERTS_DB --local --persist-to .wrangler/e2e-state -c ../alerts/wrangler.jsonc && " +
      "npx wrangler d1 migrations apply MODERATION_DB --local --persist-to .wrangler/e2e-state -c ../moderation/wrangler.jsonc && " +
      "npx wrangler d1 migrations apply SEARCH_DB --local --persist-to .wrangler/e2e-state -c ../search/wrangler.jsonc && " +
      "npx wrangler dev -c wrangler.jsonc -c ../alerts/wrangler.jsonc -c ../moderation/wrangler.jsonc -c ../search/wrangler.jsonc --port 8788 --ip 127.0.0.1 --local --persist-to .wrangler/e2e-state",
    cwd: "../apps/api",
    url: "http://127.0.0.1:8788/api/v1/health",
    timeout: 120_000,
    reuseExistingServer: !process.env.CI,
    env: { WRANGLER_SEND_METRICS: "false", WRANGLER_HIDE_BANNER: "true" },
  },
});
