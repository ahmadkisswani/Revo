import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { exportJWK, generateKeyPair } from "jose";
import path from "node:path";

/** Made-up Firebase settings for tests; the real ones only live in Worker secrets. */
export const TEST_FIREBASE_PROJECT = "revo-test-project";
export const TEST_KEY_FILE = path.resolve(process.cwd(), ".wrangler/test-google-key.json");
export const TEST_PORT = Number(process.env.REVO_TEST_PORT ?? 8799);
const PERSIST_DIR = path.resolve(process.cwd(), ".wrangler/test-state");
const WRANGLER = path.resolve(process.cwd(), "../../node_modules/wrangler/bin/wrangler.js");

let child: ChildProcess | undefined;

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
  rmSync(PERSIST_DIR, { recursive: true, force: true });
  mkdirSync(path.resolve(process.cwd(), "../web/dist"), { recursive: true });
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
      `FIREBASE_TEST_JWKS=${JSON.stringify({ keys: [{ ...(await exportJWK(publicKey)), kid, alg: "RS256", use: "sig" }] })}`,
    ].join("\n"),
  );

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
}
