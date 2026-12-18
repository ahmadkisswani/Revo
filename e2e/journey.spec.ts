import { expect, test } from "@playwright/test";

const password = "correct-horse-battery";
const uniqueEmail = () => `e2e${Date.now()}${Math.floor(Math.random() * 1000)}@example.com`;

test("a new driver signs up, edits their profile, signs out and back in", async ({ page }) => {
  const email = uniqueEmail();

  await page.goto("/");
  await page.getByRole("button", { name: "English" }).click();
  await page.getByRole("link", { name: "Create your account" }).click();

  // Mistakes are explained under each field before anything is sent.
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("Enter your name")).toBeVisible();

  await page.getByLabel("Your name").fill("Lina Haddad");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Create account" }).click();

  await expect(page).toHaveURL(/\/home$/);
  await expect(page.getByRole("heading", { name: "Your garage comes first" })).toBeVisible();

  await page.getByRole("link", { name: "Me", exact: true }).click();
  const bio = page.getByLabel("About you and your car");
  await expect(bio).toBeVisible({ timeout: 15_000 });
  await bio.fill("E46 330i, weekend track days");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("status")).toHaveText("Saved");

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/$/);

  await page.getByRole("link", { name: "I already have one" }).click();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill("wrong-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert")).toContainText("Email or password is wrong");

  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/home$/);

  await page.getByRole("link", { name: "Me", exact: true }).click();
  await expect(page.getByLabel("About you and your car")).toHaveValue("E46 330i, weekend track days");
});

test("the whole app switches to Arabic, right to left", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "العربية" }).click();

  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.getByRole("link", { name: "أنشئ حسابك" })).toBeVisible();

  // The choice is remembered.
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "ar");
});

test("signed-out visitors cannot open app pages", async ({ page }) => {
  await page.goto("/me");
  await expect(page).toHaveURL(/\/$/);
});

test("a driver adds a car with a photo and removes it", async ({ page }) => {
  await page.goto("/sign-up");
  await page.getByLabel("Your name").fill("Omar Saleh");
  await page.getByLabel("Email").fill(uniqueEmail());
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Create account" }).click();

  await page.getByRole("link", { name: "Add your car" }).click();
  await page.getByRole("button", { name: "Save car" }).click();
  await expect(page.getByText("Enter the make")).toBeVisible();

  // A real (tiny) photo; the app resizes it and strips its metadata before upload.
  await page.locator('input[type="file"]').setInputFiles({
    name: "car.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      "base64",
    ),
  });
  await page.getByLabel("Make").fill("BMW");
  await page.getByLabel("Model").fill("330i");
  await page.getByLabel("Year").selectOption("2003");
  await page.getByLabel("Nickname").fill("The silver one");
  await page.getByRole("button", { name: "Save car" }).click();

  await expect(page.getByRole("heading", { name: "My garage" })).toBeVisible();
  const card = page.getByRole("link", { name: /2003 BMW 330i/ });
  await expect(card.locator("img")).toBeVisible();

  await card.click();
  await page.getByRole("button", { name: "Remove from garage" }).click();
  await page.getByRole("button", { name: "Yes, remove it" }).click();
  await expect(page.getByRole("link", { name: "Add your car" })).toBeVisible();
});
