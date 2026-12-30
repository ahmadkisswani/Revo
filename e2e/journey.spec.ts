import type { Page } from "@playwright/test";
import { deflateSync } from "node:zlib";
import { expect, test } from "./fixtures";

const password = "correct-horse-battery";
/** Local development emails nothing; every code is this one (ADR 0015). */
const DEV_CODE = "123456";

/** Sign out lives in Settings, with a confirm step. */
async function signOut(page: Page) {
  await page.getByRole("link", { name: "Me", exact: true }).click();
  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.getByRole("button", { name: "Yes, sign out" }).click();
}

/** After sign-up comes the email code screen. */
async function confirmEmail(page: Page) {
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  await page.getByLabel("6-digit code").fill(DEV_CODE);
  await page.getByRole("button", { name: "Confirm" }).click();
  await expect(page).toHaveURL(/\/home$/);
}

const uniqueEmail = () => `e2e${Date.now()}${Math.floor(Math.random() * 1000)}@example.com`;

test("a new driver signs up, edits their profile, signs out and back in", async ({ page }) => {
  const email = uniqueEmail();

  await page.goto("/");
  // Tests start in English (see fixtures.ts), so the language button offers Arabic.
  await expect(page.getByRole("button", { name: "العربية" })).toBeVisible();
  await page.getByRole("link", { name: "Create your account" }).click();

  // Mistakes are explained under each field before anything is sent.
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("Enter your name")).toBeVisible();

  await page.getByLabel("Your name").fill("Lina Haddad");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Create account" }).click();

  // The email must be confirmed first; a wrong code is explained.
  await expect(page).toHaveURL(/\/verify-email$/);
  await expect(page.getByText(email)).toBeVisible();
  await page.getByLabel("6-digit code").fill("000000");
  await page.getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByText("That code isn't right. Check the email and try again.")).toBeVisible();
  await confirmEmail(page);
  // Home is the feed now.
  await expect(page.getByRole("link", { name: "What's new with your car?" })).toBeVisible();

  await page.getByRole("link", { name: "Me", exact: true }).click();
  // Me shows the profile; editing it is one tap away.
  await page.getByRole("link", { name: "Edit profile" }).click();
  const bio = page.getByLabel("About you and your car");
  await expect(bio).toBeVisible({ timeout: 15_000 });
  await bio.fill("E46 330i, weekend track days");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("status")).toHaveText("Saved");

  // A profile picture, shown in the circle at once.
  await page.locator(".avatar-edit input[type=file]").setInputFiles({
    name: "me.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      "base64",
    ),
  });
  await expect(page.locator('.me-profile__photo[aria-label="Change photo"]')).toBeVisible();
  await expect(page.locator(".avatar-edit .avatar img")).toHaveJSProperty("complete", true);
  expect(
    await page.locator(".avatar-edit .avatar img").evaluate((img: HTMLImageElement) => img.naturalWidth),
  ).toBeGreaterThan(0);
  // A form screen has no tab bar (ADR 0072); Back leads out of it.
  await expect(page.getByRole("navigation", { name: "Main" })).toBeHidden();
  await page.getByRole("link", { name: "Back" }).click();
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();

  await signOut(page);
  await expect(page).toHaveURL(/\/$/);

  await page.getByRole("link", { name: "Sign in", exact: true }).first().click();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill("wrong-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Email or password is wrong");

  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/home$/);

  await page.getByRole("link", { name: "Me", exact: true }).click();
  await page.getByRole("link", { name: "Edit profile" }).click();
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
  await confirmEmail(page);

  // The garage lives on the Me page.
  await page.getByRole("link", { name: "Me", exact: true }).click();
  await page.getByRole("tab", { name: "Garage" }).click();
  await page.getByRole("link", { name: "My garage" }).click();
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

test("a seller lists a part, a buyer messages them, and the seller replies", async ({ newPersonPage }) => {
  const title = `Recaro seats ${Date.now()}`;
  const seller = await newPersonPage();
  const buyer = await newPersonPage();

  for (const [page, name] of [
    [seller, "Rami Seller"],
    [buyer, "Dana Buyer"],
  ] as const) {
    await page.goto("/sign-up");
    await page.getByLabel("Your name").fill(name);
    await page.getByLabel("Email").fill(uniqueEmail());
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Create account" }).click();
    await confirmEmail(page);
  }

  // The seller lists a part with a phone number they also use on WhatsApp.
  await seller.getByRole("link", { name: "Market", exact: true }).click();
  await seller.getByRole("link", { name: "Sell or rent" }).first().click();
  await seller.getByText("A part", { exact: true }).click();
  await seller.getByLabel("What is it?").fill(title);
  await seller.getByLabel("Type").selectOption("interior");
  await seller.getByLabel("Price").fill("700");
  await seller.getByLabel("City").fill("Amman");
  await seller.getByLabel("Phone number").fill("+962 79 000 0000");
  // The WhatsApp box turns on only once a phone number is typed: wait for it, then tick it.
  const whatsapp = seller.getByLabel("I also answer on WhatsApp");
  await expect(whatsapp).toBeEnabled();
  await whatsapp.check();
  await seller.getByRole("button", { name: "Publish" }).click();
  // Selling asks for the birth year once (ADR 0039); after Save the listing is published by itself.
  await seller.getByLabel("Birth year").selectOption("1990");
  await seller.getByRole("button", { name: "Save and continue" }).click();
  await expect(seller.getByRole("heading", { name: title })).toBeVisible();
  await expect(seller.getByText("This is your listing.")).toBeVisible();

  // The buyer finds it, sees the contact options and sends a message.
  await buyer.getByRole("link", { name: "Market", exact: true }).click();
  await buyer.getByRole("tab", { name: "Parts" }).click();
  await buyer.getByLabel("Search the market").fill(title);
  await buyer.getByText(title).click();
  await expect(buyer.getByRole("link", { name: "WhatsApp" })).toHaveAttribute("href", /wa\.me\/962790000000/);
  await buyer.getByRole("button", { name: "Send" }).click();
  await expect(buyer).toHaveURL(/\/inbox\//);
  await expect(buyer.getByText("Hi, is it still available?")).toBeVisible();

  // The seller sees an unread chat and answers.
  await seller.getByRole("link", { name: /Inbox/ }).click();
  await seller.getByText("Dana Buyer").click();
  await seller.getByLabel("Write a message").fill("Yes, come see them today.");
  await seller.getByRole("button", { name: "Send" }).click();
  await expect(seller.getByText("Yes, come see them today.")).toBeVisible();

  // The buyer gets the reply without refreshing.
  // Live updates: it arrives well before the 20-second safety check.
  await expect(buyer.getByText("Yes, come see them today.")).toBeVisible({ timeout: 10_000 });
});

test("a driver adds a passkey, signs out and signs back in with it, no password", async ({ page }) => {
  // Passkeys need a real site name, so this journey uses localhost instead of 127.0.0.1.
  const site = "http://localhost:8788";
  // Chrome's built-in test authenticator stands in for Face ID or a fingerprint.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });

  await page.goto(`${site}/sign-up`);
  await page.getByLabel("Your name").fill("Yara Passkey");
  await page.getByLabel("Email").fill(uniqueEmail());
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await confirmEmail(page);

  // Right after sign-up, Home offers a passkey; it can be skipped and added later on Me.
  await expect(page.getByRole("heading", { name: "Sign in faster next time" })).toBeVisible();
  await page.getByRole("button", { name: "Not now" }).click();
  await expect(page.getByRole("heading", { name: "Sign in faster next time" })).toBeHidden();

  await page.getByRole("link", { name: "Me", exact: true }).click();
  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("link", { name: /Sign-in and security/ }).click();
  await page.getByRole("button", { name: "Add a passkey" }).click();
  await expect(page.getByRole("status")).toContainText("Passkey added");
  await expect(page.getByText("Android phone")).toBeVisible();

  await signOut(page);
  await expect(page).toHaveURL(/\/$/);

  await page.getByRole("link", { name: "Sign in", exact: true }).first().click();
  await page.getByRole("button", { name: "Sign in with a passkey" }).click();
  await expect(page).toHaveURL(/\/home$/);

  // Removing it: the passkey list is empty again.
  await page.getByRole("link", { name: "Me", exact: true }).click();
  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("link", { name: /Sign-in and security/ }).click();
  await page.getByRole("button", { name: "Remove: Android phone" }).click();
  await page.getByRole("button", { name: "Yes, remove" }).click();
  await expect(page.getByText("Android phone")).toBeHidden();
});

test("a driver posts a photo, another driver likes and comments, the author sees it", async ({
  newPersonPage,
}) => {
  const text = `Sunday drive ${Date.now()}`;
  const author = await newPersonPage();
  const friend = await newPersonPage();
  for (const [page, name] of [
    [author, "Rami Author"],
    [friend, "Dana Friend"],
  ] as const) {
    await page.goto("/sign-up");
    await page.getByLabel("Your name").fill(name);
    await page.getByLabel("Email").fill(uniqueEmail());
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Create account" }).click();
    await confirmEmail(page);
  }

  // The author writes a post with a photo.
  await author.getByRole("link", { name: "What's new with your car?" }).click();
  await author.getByPlaceholder("What's new with your car?").fill(text);
  await author.locator('input[type="file"]').setInputFiles({
    name: "car.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      "base64",
    ),
  });
  await author.getByRole("button", { name: "Share" }).click();
  await expect(author).toHaveURL(/\/posts\//);
  await expect(author.getByText(text)).toBeVisible();
  await expect(author.locator(".post img")).toBeVisible();

  // The friend opens the post from its link, likes it and comments. (Not from "For you": that
  // ranked list is kept for a few minutes, so a brand-new post isn't always on top.)
  await friend.goto(new URL(author.url()).pathname);
  const post = friend.locator("article.post", { hasText: text });
  await post.getByRole("button", { name: /^Like/ }).click();
  await expect(post.getByRole("button", { name: /^Unlike · 1/ })).toBeVisible();
  await friend.getByLabel("Write a comment").fill("Lovely colour!");
  await friend.getByRole("button", { name: "Send" }).click();
  await expect(friend.getByText("Lovely colour!")).toBeVisible();

  // The author sees one like and one comment.
  await author.reload();
  await expect(author.getByRole("button", { name: /Like · 1/ }).first()).toBeVisible();
  await expect(author.getByText("Lovely colour!")).toBeVisible();

  // The author replies, likes the comment and pins it.
  const comment = author.locator("li.comment", { hasText: "Lovely colour!" });
  await comment.getByRole("button", { name: "Reply" }).first().click();
  await expect(author.getByText("Replying to Dana Friend")).toBeVisible();
  await author.getByLabel("Write a comment").fill("Thank you!");
  await author.getByRole("button", { name: "Send" }).click();
  await expect(comment.locator(".comment--reply", { hasText: "Thank you!" })).toBeVisible();
  await comment.getByRole("button", { name: "Like", exact: true }).first().click();
  await expect(comment.getByRole("button", { name: "Like · 1" }).first()).toBeVisible();
  // Pin is in the comment's "⋯" menu (with edit, report and delete).
  await comment
    .getByRole("button", { name: /^More options for/ })
    .first()
    .click();
  await comment.getByRole("menuitem", { name: "Pin" }).click();
  await expect(author.getByText("Pinned by the author")).toBeVisible();
  // Deleting a comment asks first; saying no keeps it.
  const reply = comment.locator(".comment--reply", { hasText: "Thank you!" });
  author.once("dialog", (dialog) => dialog.dismiss());
  await reply.getByRole("button", { name: /^More options for/ }).click();
  await reply.getByRole("menuitem", { name: "Delete" }).click();
  await expect(reply).toBeVisible();
  author.once("dialog", (dialog) => dialog.accept());
  await reply.getByRole("button", { name: /^More options for/ }).click();
  await reply.getByRole("menuitem", { name: "Delete" }).click();
  await expect(reply).toBeHidden();
});

test("a driver follows another from their post and sees them in the Following feed", async ({
  newPersonPage,
}) => {
  const text = `Track day ${Date.now()}`;
  const author = await newPersonPage();
  const fan = await newPersonPage();
  for (const [page, name] of [
    [author, "Hala Racer"],
    [fan, "Fadi Fan"],
  ] as const) {
    await page.goto("/sign-up");
    await page.getByLabel("Your name").fill(name);
    await page.getByLabel("Email").fill(uniqueEmail());
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Create account" }).click();
    await confirmEmail(page);
  }

  await author.getByRole("link", { name: "What's new with your car?" }).click();
  await author.getByPlaceholder("What's new with your car?").fill(text);
  await author.getByRole("button", { name: "Share" }).click();
  await expect(author).toHaveURL(/\/posts\//);

  // The fan opens the post from its link (as if shared) and follows the author from it.
  // Not from "For you": that is a ranked list kept for a few minutes, so a brand-new post
  // is not always on top when other posts exist.
  await fan.goto(new URL(author.url()).pathname);
  await fan
    .locator("article.post", { hasText: text })
    .getByRole("link", { name: "Hala Racer" })
    .first()
    .click();
  await expect(fan.getByRole("heading", { name: "Hala Racer" }).first()).toBeVisible();
  await fan.getByRole("button", { name: "Follow" }).click();
  await expect(fan.getByRole("button", { name: "Following" })).toBeVisible();
  await expect(fan.getByRole("link", { name: "1 follower", exact: true })).toBeVisible();
  await expect(fan.getByText(text)).toBeVisible();

  // The author gets an alert with a number on the Alerts tab.
  await expect(async () => {
    await author.reload();
    await expect(author.getByRole("link", { name: /Alerts/ }).locator(".tabbar__badge")).toBeVisible({
      timeout: 1000,
    });
  }).toPass({ timeout: 15_000 });
  await author.getByRole("link", { name: /Alerts/ }).click();
  await expect(author.getByText("started following you")).toBeVisible();
  await expect(author.getByRole("link", { name: /Alerts/ }).locator(".tabbar__badge")).toBeHidden();

  // The author's post shows up in the fan's Following feed.
  await fan.getByRole("link", { name: "Home", exact: true }).click();
  await fan.getByRole("tab", { name: "Following" }).click();
  await expect(async () => {
    await fan.reload();
    await expect(fan.getByText(text)).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 15_000 });
});

test("a driver who forgot their password gets a code and chooses a new one", async ({ page }) => {
  const email = uniqueEmail();
  await page.goto("/sign-up");
  await page.getByLabel("Your name").fill("Rami Saleh");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await confirmEmail(page);
  await page.getByRole("link", { name: "Me", exact: true }).click();
  await signOut(page);
  await expect(page).toHaveURL(/\/$/);

  await page.getByRole("link", { name: "Sign in", exact: true }).first().click();
  await page.getByRole("link", { name: "Forgot your password?" }).click();
  // The page loads on first use; wait for it so the email goes into its field, not sign-in's.
  await expect(page.getByRole("heading", { name: "Forgot your password?" })).toBeVisible();
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Send code" }).click();
  await expect(page.getByRole("heading", { name: "Choose a new password" })).toBeVisible();
  // Asking again too soon is not possible: the button counts down.
  await expect(page.getByRole("button", { name: /Send a new code in \d+s/ })).toBeDisabled();

  await page.getByLabel("6-digit code").fill(DEV_CODE);
  await page.getByLabel("New password").fill("a-brand-new-password");
  await page.getByRole("button", { name: "Change password" }).click();
  await expect(page).toHaveURL(/\/home$/);

  await page.getByRole("link", { name: "Me", exact: true }).click();
  await signOut(page);
  await page.getByRole("link", { name: "Sign in", exact: true }).first().click();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill("a-brand-new-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/home$/);
});

test("rude posts are blocked, then a warning, then a suspension shown on every screen", async ({ page }) => {
  await page.goto("/sign-up");
  await page.getByLabel("Your name").fill("Faris Rude");
  await page.getByLabel("Email").fill(uniqueEmail());
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await confirmEmail(page);

  await page.getByRole("link", { name: "What's new with your car?" }).click();
  const box = page.getByPlaceholder("What's new with your car?");
  const share = page.getByRole("button", { name: "Share" });

  await box.fill("fuck this traffic");
  await share.click();
  await expect(page.getByRole("alert")).toContainText("This can't be posted: it breaks Revo's rules");
  await share.click();
  await share.click();
  await expect(page.getByRole("alert")).toContainText("This is your warning");
  await share.click();
  await expect(page.getByRole("alert").first()).toContainText("suspended");
  await expect(
    page.getByText(/Your account is suspended until .+ You can still look around\./),
  ).toBeVisible();

  // Still on every screen. (The post form has no tab bar, so leave it first.)
  await page.getByRole("link", { name: "Cancel" }).click();
  await page.getByRole("link", { name: "Market", exact: true }).click();
  await expect(page.getByText(/Your account is suspended until/)).toBeVisible();
});

test("search finds a post and its author while typing", async ({ page }) => {
  const word = `nitrous${Date.now().toString(36)}`;
  await page.goto("/sign-up");
  await page.getByLabel("Your name").fill("Search Driver");
  await page.getByLabel("Email").fill(uniqueEmail());
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await confirmEmail(page);

  await page.getByRole("link", { name: "What's new with your car?" }).click();
  await page.getByPlaceholder("What's new with your car?").fill(`Dyno day with the ${word} kit`);
  await page.getByRole("button", { name: "Share" }).click();
  await expect(page).toHaveURL(/\/posts\//);

  await page.getByRole("link", { name: "Home", exact: true }).click();
  await page.getByRole("link", { name: "Search", exact: true }).click();
  const box = page.getByRole("searchbox", { name: "Search Revo" });
  await box.fill(word.slice(0, 8));
  // The search lives in the address. Half a word is enough; the index updates through an event,
  // so reload until it has arrived.
  await expect(page).toHaveURL(new RegExp(`q=${word.slice(0, 8)}`));
  await expect(async () => {
    await page.reload();
    await expect(page.locator("article.post", { hasText: word })).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 20_000 });

  await page.getByRole("tab", { name: "People" }).click();
  await box.fill("Search Driv");
  await expect(page.getByRole("link", { name: /Search Driver/ }).first()).toBeVisible({ timeout: 15_000 });
});

test("a signed-out visitor with the light theme opening an app link sees the dark landing", async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem("revo.theme", "light"));
  await page.goto("/home");
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("link", { name: "Create your account" })).toBeVisible();
  await expect(page.locator("html")).not.toHaveAttribute("data-theme", "light");
});

/** A tall solid PNG (w×h), made here so the test needs no image files. */
function tallPng(w: number, h: number): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf: Buffer) => {
    let c = 0xffffffff;
    for (const b of buf) c = crcTable[(c ^ b) & 0xff]! ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(8 + data.length + 4);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc(body), 8 + data.length);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(w, 0);
  header.writeUInt32BE(h, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(w * 3, 0x60)]);
  const pixels = deflateSync(Buffer.concat(Array.from({ length: h }, () => row)));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", pixels),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

test("a tall group photo stays in its box: above the tabs, and above the group's name when sharing", async ({
  page,
  baseURL,
}) => {
  await page.goto("/sign-up");
  await page.getByLabel("Your name").fill("Rana Photo");
  await page.getByLabel("Email").fill(uniqueEmail());
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await confirmEmail(page);

  const headers = { "X-Revo-Client": "web", Origin: baseURL! };
  const created = await page.request.post("/api/v1/groups", {
    headers,
    data: { name: "Tall photo club", about: "", rules: "", make: "", model: "", visibility: "public" },
  });
  expect(created.ok()).toBe(true);
  const group = (await created.json()) as { id: string };
  const photo = await page.request.put(`/api/v1/groups/${group.id}/photo`, {
    headers: { ...headers, "Content-Type": "image/png" },
    data: tallPng(200, 600),
  });
  expect(photo.ok()).toBe(true);
  const post = await page.request.post("/api/v1/posts", {
    headers,
    multipart: { body: "Hello group", groupId: group.id },
  });
  expect(post.ok()).toBe(true);

  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto(`/groups/${group.id}`);
    const img = page.locator(".group-head__pic img");
    await expect(img).toBeVisible();
    await expect(img).toHaveJSProperty("complete", true);
    const pic = (await img.boundingBox())!;
    const tabs = (await page.getByRole("tablist").boundingBox())!;
    expect(pic.y + pic.height).toBeLessThanOrEqual(tabs.y);
    // The photo is cropped to its square, not stretched taller.
    expect(Math.abs(pic.height - pic.width)).toBeLessThanOrEqual(1);
  }

  await page.locator(".post").first().getByRole("button", { name: "Share" }).click();
  const tile = page.locator(".share__groups .share__person").first();
  const face = (await tile.locator("img").boundingBox())!;
  const name = (await tile.locator(".share__name").boundingBox())!;
  expect(face.y + face.height).toBeLessThanOrEqual(name.y);
});

test("a signed-out visitor opens a shared post, signs up, and lands back on the post", async ({
  newPersonPage,
}) => {
  const text = `Shared drive ${Date.now()}`;
  const author = await newPersonPage();
  // The sign-up box "let people without Revo open my shared links" starts unticked; they tick it.
  await author.goto("/sign-up");
  await author.getByLabel("Your name").fill("Lina Sharer");
  await author.getByLabel("Email").fill(uniqueEmail());
  await author.getByLabel("Password", { exact: true }).fill(password);
  const consent = author.getByRole("checkbox", { name: /people without Revo open/ });
  await expect(consent).not.toBeChecked();
  await consent.check();
  await author.getByRole("button", { name: "Create account" }).click();
  await confirmEmail(author);
  await author.getByRole("link", { name: "What's new with your car?" }).click();
  await author.getByPlaceholder("What's new with your car?").fill(text);
  await author.locator('input[type="file"]').setInputFiles({
    name: "car.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      "base64",
    ),
  });
  await author.getByRole("button", { name: "Share" }).click();
  await expect(author).toHaveURL(/\/posts\//);
  const link = new URL(author.url()).pathname;

  // Someone without Revo opens the link: the post, read-only, and a link preview in the page head.
  const visitor = await newPersonPage();
  await visitor.goto(link);
  await expect(visitor.getByText(text)).toBeVisible();
  await expect(visitor.getByRole("heading", { name: "Lina Sharer" })).toBeVisible();
  await expect(visitor.locator('meta[property="og:title"]')).toHaveAttribute(
    "content",
    "Lina Sharer on Revo",
  );
  await expect(visitor.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex");

  // They join, confirm their email, and are back on the same post, now in the app.
  await visitor.getByRole("link", { name: "Join Revo" }).click();
  await visitor.getByLabel("Your name").fill("Omar Visitor");
  await visitor.getByLabel("Email").fill(uniqueEmail());
  await visitor.getByLabel("Password", { exact: true }).fill(password);
  await visitor.getByRole("button", { name: "Create account" }).click();
  await expect(visitor.getByRole("heading", { name: "Check your email" })).toBeVisible();
  await visitor.getByLabel("6-digit code").fill(DEV_CODE);
  await visitor.getByRole("button", { name: "Confirm" }).click();
  await expect(visitor).toHaveURL(new RegExp(`${link}$`));
  await expect(visitor.getByText(text)).toBeVisible();
  await expect(visitor.getByRole("link", { name: "Join Revo" })).toHaveCount(0);
});

test("I edit my post's words from its menu and it shows as edited", async ({ page }) => {
  await page.goto("/sign-up");
  await page.getByLabel("Your name").fill("Edit Driver");
  await page.getByLabel("Email").fill(uniqueEmail());
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await confirmEmail(page);

  await page.getByRole("link", { name: "What's new with your car?" }).click();
  await page.getByPlaceholder("What's new with your car?").fill("New tyres fitted");
  await page.getByRole("button", { name: "Share" }).click();
  await expect(page).toHaveURL(/\/posts\//);

  // "Edit post" is in the post's "⋯" menu (the server says it is mine: canEdit).
  await page.getByRole("button", { name: "More options" }).click();
  await page.getByRole("menuitem", { name: "Edit post" }).click();
  await expect(page).toHaveURL(/\/posts\/[^/]+\/edit$/);
  await expect(page.getByRole("heading", { name: "Edit post" })).toBeVisible();
  const text = page.getByLabel("What's new with your car?");
  await expect(text).toHaveValue("New tyres fitted");
  await text.fill("New tyres fitted, and an alignment");
  await page.getByRole("button", { name: "Save" }).click();

  await expect(page).toHaveURL(/\/posts\/[^/]+$/);
  await expect(page.getByText("New tyres fitted, and an alignment")).toBeVisible();
  await expect(page.locator(".post__meta")).toContainText("edited");
});
