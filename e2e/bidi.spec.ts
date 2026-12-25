import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";

/**
 * Arabic pages with Latin text inside (ADR 0071). jsdom can't lay out text, so these check what a
 * real browser draws: where each character ends up on the screen.
 */

const DEV_CODE = "123456";
const api = (path: string) => `/api/v1${path}`;
const headers = { "X-Revo-Client": "web" };

async function signUp(page: Page, name = "Nour Khalil") {
  await page.goto("/sign-up");
  await page.getByLabel("Your name").fill(name);
  await page.getByLabel("Email").fill(`bidi${Date.now()}${Math.floor(Math.random() * 1000)}@example.com`);
  await page.getByLabel("Password", { exact: true }).fill("correct-horse-battery");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByLabel("6-digit code").fill(DEV_CODE);
  await page.getByRole("button", { name: "Confirm" }).click();
  await expect(page).toHaveURL(/\/home$/);
  // The profile is made a moment after sign-up.
  await expect.poll(async () => (await page.request.get(api("/people/me"), { headers })).status()).toBe(200);
  await page.request.put(api("/people/me/details"), { headers, data: { birthYear: 1990 } });
}

/** The left edge on screen of the character at `index` in the element's text. */
function leftOf(element: Locator, index: number) {
  return element.evaluate((node, at) => {
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    let offset = at;
    for (let text = walker.nextNode(); text; text = walker.nextNode()) {
      const length = text.textContent?.length ?? 0;
      if (offset < length) {
        const range = document.createRange();
        range.setStart(text, offset);
        range.setEnd(text, offset + 1);
        return range.getBoundingClientRect().left;
      }
      offset -= length;
    }
    throw new Error("no such character");
  }, index);
}

test("Arabic pages keep #tags and car names in order, and Latin headings on the page's side", async ({
  page,
}) => {
  await signUp(page);
  const post = await page.request.post(api("/posts"), {
    headers,
    data: { body: "مشوار الجمعة على طريق البحر الميت 🚗 #sundayrun" },
  });
  expect(post.ok()).toBe(true);
  const { id: postId } = (await post.json()) as { id: string };
  const car = await page.request.post(api("/garage/cars"), {
    headers,
    data: { make: "Toyota", model: "GR86", year: 2022 },
  });
  expect(car.ok()).toBe(true);
  const { id: carId } = (await car.json()) as { id: string };

  await page.evaluate(() => localStorage.setItem("revo.language", "ar"));
  await page.goto(`/posts/${postId}`);
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");

  // "#sundayrun", not "sundayrun#": the # is left of the word.
  const tag = page.locator(".post__body .tag-link").first();
  await expect(tag).toHaveText("#sundayrun");
  expect(await leftOf(tag, 0)).toBeLessThan(await leftOf(tag, 1));

  await page.goto(`/cars/${carId}`);
  const heading = page.getByRole("heading", { level: 1 });
  await expect(heading).toContainText("2022 Toyota GR86");
  // "2" (index 0) is left of "T" (index 5), so the year stays in front.
  expect(await leftOf(heading, 0)).toBeLessThan(await leftOf(heading, 5));
  // The heading follows the Arabic page: its text ends at the right edge, like the buttons under it.
  const box = (await heading.boundingBox())!;
  const lastRight = await heading.evaluate((node) => {
    const range = document.createRange();
    range.selectNodeContents(node);
    return range.getBoundingClientRect().right;
  });
  expect(Math.abs(box.x + box.width - lastRight)).toBeLessThan(2);
});

test("a long Latin listing title in the Arabic inbox is cut at its end, not its start", async ({
  page,
  newPersonPage,
}) => {
  const seller = await newPersonPage();
  await signUp(seller, "Laith Haddad");
  const title = "BBS RS 18 inch forged rims, set of four, with almost new Michelin tyres";
  const listing = await seller.request.post(api("/market/listings"), {
    headers,
    data: {
      category: "part",
      title,
      partType: "wheels",
      condition: "used",
      price: 950,
      currency: "JOD",
      city: "Amman",
      description: "5x114.3, straight, no cracks.",
    },
  });
  expect(listing.ok()).toBe(true);
  const { id: listingId } = (await listing.json()) as { id: string };

  await signUp(page);
  const message = await page.request.post(api(`/market/listings/${listingId}/messages`), {
    headers,
    data: { body: "Is the price negotiable?" },
  });
  expect(message.ok()).toBe(true);

  await page.evaluate(() => localStorage.setItem("revo.language", "ar"));
  await page.goto("/inbox");
  const line = page.locator(".conversation__listing");
  const island = line.locator("bdi");
  await expect(island).toHaveText(title);
  // The title's first letter is on screen, inside the row (an Arabic row used to cut it off on
  // the left), and the title is cut at its end with "…".
  const lineBox = (await line.boundingBox())!;
  expect(await leftOf(island, 0)).toBeGreaterThanOrEqual(lineBox.x - 1);
  expect(await island.evaluate((node) => node.scrollWidth > node.clientWidth)).toBe(true);
});
