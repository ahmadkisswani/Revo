import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

/** ADR 0069: the app opens on the data saved on the phone, then shows the fresh data. */

const DEV_CODE = "123456";
/** The e2e server keeps its data between runs: texts carry a run id so each test finds its own. */
const run = Date.now().toString(36);
const uniqueEmail = () => `cache${Date.now()}${Math.floor(Math.random() * 1000)}@example.com`;

async function signUp(page: Page, name: string) {
  await page.goto("/sign-up");
  await page.getByLabel("Your name").fill(name);
  await page.getByLabel("Email").fill(uniqueEmail());
  await page.getByLabel("Password", { exact: true }).fill("correct-horse-battery");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByLabel("6-digit code").fill(DEV_CODE);
  await page.getByRole("button", { name: "Confirm" }).click();
  await expect(page).toHaveURL(/\/home$/);
}

async function post(page: Page, body: string) {
  const origin = new URL(page.url()).origin;
  await expect
    .poll(async () => {
      const res = await page.request.post("/api/v1/posts", {
        multipart: { body },
        headers: { "X-Revo-Client": "web", Origin: origin },
      });
      return res.status();
    })
    .toBe(201);
}

/** What the app saved on the phone (IndexedDB), as text, or null. */
const saved = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<string | null>((resolve) => {
        const open = indexedDB.open("revo-cache", 1);
        open.onupgradeneeded = () => open.result.createObjectStore("kv");
        open.onsuccess = () => {
          const get = open.result.transaction("kv").objectStore("kv").get("query-cache");
          get.onsuccess = () => resolve((get.result as string | undefined) ?? null);
          get.onerror = () => resolve(null);
        };
        open.onerror = () => resolve(null);
      }),
  );

test("after a reload the saved feed shows at once, then the fresh one replaces it", async ({ page }) => {
  // The Following feed: my own posts, newest first (For you is ranked).
  await page.addInitScript(() => localStorage.setItem("revo.feedScope", "following"));
  await signUp(page, "Cache Driver");
  await post(page, `Saved before the reload ${run}`);
  await page.goto("/home");
  await expect(page.getByText(`Saved before the reload ${run}`)).toBeVisible();
  await expect.poll(async () => (await saved(page))?.includes(`Saved before the reload ${run}`)).toBe(true);
  // Nothing secret is written to the phone.
  expect(await saved(page)).not.toMatch(/password|correct-horse/);

  await post(page, `Posted while the app was closed ${run}`);
  // The server is slow to send the feed: the saved one must not wait for it.
  let release: () => void = () => undefined;
  const held = new Promise<void>((done) => (release = done));
  await page.route("**/api/v1/posts/feed**", async (route) => {
    await held;
    await route.continue();
  });
  await page.reload();
  await expect(page.getByText(`Saved before the reload ${run}`)).toBeVisible({ timeout: 3000 });
  await expect(page.getByText(`Posted while the app was closed ${run}`)).toHaveCount(0);

  release();
  await expect(page.getByText(`Posted while the app was closed ${run}`)).toBeVisible();
  await page.unroute("**/api/v1/posts/feed**");
});

test("signing out removes the saved data from the phone", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("revo.feedScope", "following"));
  await signUp(page, "Leaving Driver");
  await post(page, `Only for me to see ${run}`);
  await page.goto("/home");
  await expect(page.getByText(`Only for me to see ${run}`)).toBeVisible({ timeout: 15_000 });
  await expect.poll(async () => (await saved(page)) !== null).toBe(true);

  await page.getByRole("link", { name: "Me", exact: true }).click();
  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.getByRole("button", { name: "Yes, sign out" }).click();
  await expect.poll(async () => saved(page)).toBeNull();
});
