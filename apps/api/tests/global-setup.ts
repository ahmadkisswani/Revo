import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import path from "node:path";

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
  for (const db of ["AUTH_DB", "PEOPLE_DB", "GARAGE_DB", "MARKET_DB"]) {
    wrangler(["d1", "migrations", "apply", db, "--local", "--persist-to", PERSIST_DIR]);
  }
  child = spawn(
    process.execPath,
    [
      WRANGLER,
      "dev",
      "--port",
      String(TEST_PORT),
      "--ip",
      "127.0.0.1",
      "--local",
      "--persist-to",
      PERSIST_DIR,
    ],
    { stdio: "ignore", env: { ...process.env } },
  );
  await waitForHealth();
}

export async function teardown() {
  child?.kill();
}
