import { test as base, type BrowserContext, type Page } from "@playwright/test";

export { expect } from "@playwright/test";

/**
 * Runs in every page before the app's own code. It marks the phone "install Revo" hint as
 * seen (it opens after a 3-second timer and can cover buttons on slow machines) and starts
 * the app in English. It only fills keys that are empty, so a test that changes the
 * language keeps its choice after a reload.
 */
function presetStorage() {
  const defaults: Record<string, string> = { "revo.installHint": "seen", "revo.language": "en" };
  for (const [key, value] of Object.entries(defaults)) {
    if (localStorage.getItem(key) === null) localStorage.setItem(key, value);
  }
}

export async function prepareContext(context: BrowserContext) {
  await context.addInitScript(presetStorage);
}

export const test = base.extend<{
  /** A page in a new, separate browser (another person). Closed after the test. */
  newPersonPage: () => Promise<Page>;
}>({
  context: async ({ context }, use) => {
    await prepareContext(context);
    await use(context);
  },
  newPersonPage: async ({ browser }, use) => {
    const contexts: BrowserContext[] = [];
    await use(async () => {
      const context = await browser.newContext();
      contexts.push(context);
      await prepareContext(context);
      return context.newPage();
    });
    for (const context of contexts) await context.close();
  },
});
