import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

const password = "correct-horse-battery";
const DEV_CODE = "123456";
const uniqueEmail = () => `legal${Date.now()}${Math.floor(Math.random() * 1000)}@example.com`;

async function signUp(page: Page, email: string) {
  await page.goto("/sign-up");
  await page.getByLabel("Your name").fill("Rami Device");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByLabel("6-digit code").fill(DEV_CODE);
  await page.getByRole("button", { name: "Confirm" }).click();
  await expect(page).toHaveURL(/\/home$/);
}

test("Privacy, Terms and Help open signed out, from sign-in, in English and Arabic", async ({ page }) => {
  await page.goto("/sign-in");
  await page.getByRole("link", { name: "Privacy", exact: true }).click();
  await expect(page).toHaveURL(/\/privacy$/);
  await expect(page.getByRole("heading", { level: 1, name: "Privacy Policy" })).toBeVisible();
  await expect(page.getByText("Effective date: [Effective date]")).toBeVisible();
  // The contact email comes from GET /config (config/site.json), not from the page.
  const config = await (
    await page.request.get("/api/v1/config", { headers: { "X-Revo-Client": "web" } })
  ).json();
  await expect(page.getByRole("link", { name: config.contactEmail })).toHaveAttribute(
    "href",
    `mailto:${config.contactEmail}`,
  );

  await page.getByRole("link", { name: "Terms", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Terms of Use" })).toBeVisible();
  await page.getByRole("link", { name: "Help", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Help" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Get Revo on your phone" })).toBeVisible();

  await page.getByRole("button", { name: "العربية" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "المساعدة" })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");

  // Signed out, the back link goes to the welcome page.
  await page.goto("/sign-up");
  await expect(page.getByRole("link", { name: "الشروط", exact: true })).toBeVisible();
});

test("Settings › Devices lists both sign-ins and signs out the other one", async ({
  page,
  newPersonPage,
}) => {
  const email = uniqueEmail();
  await signUp(page, email);

  const other = await newPersonPage();
  await other.goto("/sign-in");
  await other.getByLabel("Email").fill(email);
  await other.getByLabel("Password", { exact: true }).fill(password);
  await other.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(other).toHaveURL(/\/home$/);

  await page.goto("/settings");
  await expect(page.getByRole("link", { name: "Privacy" })).toBeVisible();
  await page.getByRole("link", { name: "Devices" }).click();
  await expect(page.getByText("This browser", { exact: false })).toBeVisible();
  // This browser can't be signed out here; the other one can.
  await expect(page.getByRole("button", { name: /^Sign out: / })).toHaveCount(1);

  await page.getByRole("button", { name: "Sign out all other devices" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Sign out all other devices" }).click();
  await expect(page.getByText("Only this browser is signed in.")).toBeVisible();

  // The other browser is signed out on its next request.
  await other.reload();
  await expect(other).toHaveURL(/\/$/);
});
