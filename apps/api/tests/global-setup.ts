import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { exportJWK, generateKeyPair } from "jose";
import { createServer, type Server } from "node:http";
import path from "node:path";

/** Made-up Firebase settings for tests; the real ones only live in Worker secrets. */
export const TEST_FIREBASE_PROJECT = "revo-test-project";
export const TEST_KEY_FILE = path.resolve(process.cwd(), ".wrangler/test-google-key.json");
export const TEST_PORT = Number(process.env.REVO_TEST_PORT ?? 8799);
const PERSIST_DIR = path.resolve(process.cwd(), ".wrangler/test-state");
const WRANGLER = path.resolve(process.cwd(), "../../node_modules/wrangler/bin/wrangler.js");

let child: ChildProcess | undefined;
let giphy: Server | undefined;
export const FAKE_GIPHY_PORT = TEST_PORT + 11;
const MODERATION_VARS = path.resolve(process.cwd(), "../moderation/.dev.vars");
let wroteModerationVars = false;
const STUB_PAGE = path.resolve(process.cwd(), "../web/dist/index.html");
let wroteStubPage = false;

/** A stand-in for GIPHY (ADR 0034): one clean GIF and one adult GIF, so tests never call GIPHY. */
const FAKE_GIFS: Record<string, { id: string; rating: string; title: string; images: object }> = {
  carGif01: {
    id: "carGif01",
    rating: "g",
    title: "Car drift",
    images: { fixed_width: { width: "200", height: "112" } },
  },
  adultGif9: {
    id: "adultGif9",
    rating: "r",
    title: "Not for us",
    images: { fixed_width: { width: "200", height: "200" } },
  },
};
/**
 * What the fake moderation model flags, and how sure it is (0–1), like OpenAI's answer.
 * TESTHARASS is flagged but below the posting threshold (ADR 0066): it can be posted, and only
 * matters once reported (ADR 0046). TESTVIOLENT is plain violence (a crash): never blocked.
 */
const FAKE_MODERATION_MARKERS: [word: string, flag: string, score: number][] = [
  ["TESTHARASS", "harassment", 0.6],
  ["TESTVIOLENT", "violence", 0.9],
  ["TESTBULLY", "harassment", 0.95],
  ["TESTTHREAT", "harassment/threatening", 0.9],
  ["TESTTHREAT", "harassment", 0.85],
  ["TESTTHREAT", "violence", 0.85],
  ["TESTSELFHARM", "self-harm/instructions", 0.9],
  ["TESTHATE", "hate", 0.9],
  // A threat the model isn't sure of: blocked, a normal strike (not a suspension).
  ["TESTTHREATMID", "harassment/threatening", 0.6],
  // Too low alone; enough when the word list also saw a threat-like phrase ("بقتلك").
  ["TESTTHREATLOW", "harassment/threatening", 0.35],
];
/** The fake answers this one after 4 s: longer than the text check waits (2.5 s). */
const FAKE_MODERATION_SLOW = "TESTSLOW";

/** Words the fake moderation model flags once a test armed them, with each flag's score. */
const ARMED = new Map<string, Record<string, number>>();
function startFakeGiphy(): Promise<void> {
  giphy = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    // Also stands in for Google's photo host (ADR 0039).
    if (url.pathname.startsWith("/google-photo.png")) {
      res.writeHead(200, { "content-type": "image/png" });
      return res.end(
        Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
          "base64",
        ),
      );
    }
    // Also stands in for OpenAI's moderation model (ADR 0046): flags only test marker words.
    if (url.pathname === "/v1/moderations") {
      let raw = "";
      req.on("data", (chunk) => (raw += chunk));
      req.on("end", () => {
        // A list of strings: one answer each. A list of parts (text and photo): one answer.
        const input =
          (JSON.parse(raw || "{}") as { input?: (string | { type: string; text?: string })[] }).input ?? [];
        const texts =
          input.length > 0 && input.every((i) => typeof i === "string")
            ? (input as string[])
            : [input.map((i) => (typeof i === "string" ? i : (i.text ?? ""))).join(" ")];
        const results = texts.map((text) => {
          const categories: Record<string, boolean> = {};
          const category_scores: Record<string, number> = {};
          for (const [word, flag, score] of FAKE_MODERATION_MARKERS) {
            if (!new RegExp(`${word}(?![A-Z])`).test(text)) continue;
            categories[flag] = true;
            category_scores[flag] = Math.max(category_scores[flag] ?? 0, score);
          }
          // Words a test armed (ADR 0067): clean when posted, flagged when reported later.
          for (const [word, flags] of ARMED)
            if (text.includes(word))
              for (const [flag, score] of Object.entries(flags)) {
                categories[flag] = score >= 0.5;
                category_scores[flag] = score;
              }
          return { flagged: Object.values(categories).some(Boolean), categories, category_scores };
        });
        const delay = texts.some((text) => text.includes(FAKE_MODERATION_SLOW)) ? 4_000 : 0;
        setTimeout(() => send(200, { results }), delay);
      });
      return;
    }
    // Tests arm a word (ADR 0067): from now on the fake model flags it, as if it had been down
    // when the thing was posted. Each test uses its own word, so tests don't touch each other.
    if (url.pathname === "/fake/moderation/arm" && req.method === "POST") {
      let raw = "";
      req.on("data", (chunk) => (raw += chunk));
      req.on("end", () => {
        const { word, flags } = JSON.parse(raw) as { word: string; flags: Record<string, number> };
        ARMED.set(word, flags);
        send(200, {});
      });
      return;
    }
    if (url.searchParams.get("api_key") !== "test-giphy-key") return send(401, {});
    if (/^\/v1\/(gifs|stickers)\/(trending|search)$/.test(url.pathname)) {
      const data = Object.values(FAKE_GIFS);
      return send(200, { data, pagination: { total_count: data.length, count: data.length, offset: 0 } });
    }
    const gif = FAKE_GIFS[url.pathname.replace("/v1/gifs/", "")];
    return gif ? send(200, { data: gif }) : send(404, {});
  });
  return new Promise((resolve) => giphy!.listen(FAKE_GIPHY_PORT, "127.0.0.1", resolve));
}

function wrangler(args: string[]) {
  execFileSync(process.execPath, [WRANGLER, ...args], { stdio: "inherit" });
}

async function waitForHealth(timeoutMs = 120_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${TEST_PORT}/api/v1/health`);
      if (response.ok) return;
    } catch {
      // not up yet
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error("The test Worker did not start");
}

/** Starts the real Worker (D1, Queues, rate limits) locally with fresh databases. */
export async function setup() {
  await startFakeGiphy();
  rmSync(PERSIST_DIR, { recursive: true, force: true });
  mkdirSync(path.resolve(process.cwd(), "../web/dist"), { recursive: true });
  // Link previews rewrite the app's page (ADR 0073); without a web build there is none, so a
  // small stand-in is written for the test run (and removed after it).
  if (!existsSync(STUB_PAGE)) {
    writeFileSync(
      STUB_PAGE,
      '<!doctype html><html lang="en"><head><meta charset="UTF-8" /><meta name="description" content="Revo: the social app for people who love their cars." /><title>Revo</title></head><body><div id="root"></div></body></html>',
    );
    wroteStubPage = true;
  }
  for (const db of [
    "AUTH_DB",
    "PEOPLE_DB",
    "GARAGE_DB",
    "MARKET_DB",
    "POSTS_DB",
    "ANALYTICS_DB",
    "CHATS_DB",
    "GROUPS_DB",
  ]) {
    wrangler(["d1", "migrations", "apply", db, "--local", "--persist-to", PERSIST_DIR]);
  }
  // Services in their own Workers keep their own databases (ADR 0014).
  wrangler([
    "d1",
    "migrations",
    "apply",
    "ALERTS_DB",
    "--local",
    "--persist-to",
    PERSIST_DIR,
    "-c",
    "../alerts/wrangler.jsonc",
  ]);
  wrangler([
    "d1",
    "migrations",
    "apply",
    "MODERATION_DB",
    "--local",
    "--persist-to",
    PERSIST_DIR,
    "-c",
    "../moderation/wrangler.jsonc",
  ]);
  wrangler([
    "d1",
    "migrations",
    "apply",
    "SEARCH_DB",
    "--local",
    "--persist-to",
    PERSIST_DIR,
    "-c",
    "../search/wrangler.jsonc",
  ]);
  // A throwaway signing key: the Worker trusts its public half (development only), and tests
  // sign fake Google tokens with the private half.
  const { publicKey, privateKey } = await generateKeyPair("RS256", { extractable: true });
  const kid = "revo-test-key";
  writeFileSync(TEST_KEY_FILE, JSON.stringify({ ...(await exportJWK(privateKey)), kid, alg: "RS256" }));
  const envFile = path.resolve(PERSIST_DIR, "test.env");
  writeFileSync(
    envFile,
    [
      "FIREBASE_API_KEY=test-api-key",
      `FIREBASE_AUTH_DOMAIN=${TEST_FIREBASE_PROJECT}.example.com`,
      `FIREBASE_PROJECT_ID=${TEST_FIREBASE_PROJECT}`,
      "FIREBASE_APP_ID=test-app-id",
      "ADMIN_IDS=admin@test.revo",
      "GIPHY_API_KEY=test-giphy-key",
      `GIPHY_API_BASE=http://127.0.0.1:${FAKE_GIPHY_PORT}`,
      `GOOGLE_PHOTO_TEST_ORIGIN=http://127.0.0.1:${FAKE_GIPHY_PORT}`,
      `FIREBASE_TEST_JWKS=${JSON.stringify({ keys: [{ ...(await exportJWK(publicKey)), kid, alg: "RS256", use: "sig" }] })}`,
    ].join("\n"),
  );

  // The moderation Worker reads its own .dev.vars (--env-file only reaches the main Worker).
  // Written only for the test run, and only when the developer has none of their own.
  if (!existsSync(MODERATION_VARS)) {
    writeFileSync(
      MODERATION_VARS,
      [
        "OPENAI_API_KEY=test-openai-key",
        `OPENAI_MODERATION_URL=http://127.0.0.1:${FAKE_GIPHY_PORT}/v1/moderations`,
        "# written by apps/api/tests/global-setup.ts, removed after the tests",
      ].join("\n"),
    );
    wroteModerationVars = true;
  }

  child = spawn(
    process.execPath,
    [
      WRANGLER,
      "dev",
      // The main Worker first, then each service Worker it calls.
      "-c",
      "wrangler.jsonc",
      "-c",
      "../alerts/wrangler.jsonc",
      "-c",
      "../moderation/wrangler.jsonc",
      "-c",
      "../search/wrangler.jsonc",
      "--port",
      String(TEST_PORT),
      "--ip",
      "127.0.0.1",
      "--local",
      "--persist-to",
      PERSIST_DIR,
      "--env-file",
      envFile,
    ],
    { stdio: "ignore", env: { ...process.env } },
  );
  await waitForHealth();
}

export async function teardown() {
  child?.kill();
  if (wroteModerationVars) rmSync(MODERATION_VARS, { force: true });
  if (wroteStubPage) rmSync(STUB_PAGE, { force: true });
  giphy?.close();
}
