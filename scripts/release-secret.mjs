#!/usr/bin/env node
// Decides, during "Release to production" (ADR 0085), whether a first-release secret
// (PASSWORD_PEPPER, VAPID_PRIVATE_JWK) may be created. It prints "present" or "create".
// "create" needs BOTH proofs:
//   1. Cloudflare answers that the secret is not on the production Worker: the secret list has
//      no such name, or the Worker does not exist (error code 10007 only, read from the JSON);
//   2. the production database has no rows that depend on it (each table is missing or empty).
// Anything else (another error, a failed query, rows found) stops the release: then the secret
// must be restored by hand, never made again. Secret values are never read or printed.
//
// Usage: node scripts/release-secret.mjs <wrangler.jsonc> <SECRET> <DB_BINDING> <table> [table ...]
// Needs CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const API = "https://api.cloudflare.com/client/v4";

/** The production Worker name and the id of one D1 binding, from a wrangler.jsonc text. */
export function readProductionConfig(text, binding) {
  const json = text
    .replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (m, s) => s ?? "")
    .replace(/,(\s*[}\]])/g, "$1");
  const prod = JSON.parse(json).env?.production;
  const db = prod?.d1_databases?.find((d) => d.binding === binding);
  if (!prod?.name || !db?.database_id)
    throw new Error(`No production Worker name or ${binding} in the config.`);
  return { worker: prod.name, databaseId: db.database_id };
}

async function call(fetchFn, url, init) {
  const res = await fetchFn(url, init);
  let body;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  return { status: res.status, body: body && typeof body === "object" ? body : null };
}

async function count(o, sql, params) {
  const { body } = await call(o.fetch, `${API}/accounts/${o.accountId}/d1/database/${o.databaseId}/query`, {
    method: "POST",
    headers: { Authorization: `Bearer ${o.token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ sql, params }),
  });
  const n = body?.success === true ? body.result?.[0]?.results?.[0]?.n : undefined;
  if (body?.result?.[0]?.success !== true || !Number.isInteger(n))
    throw new Error(`The production database check failed (${sql}). Stopping: nothing was created.`);
  return n;
}

/** "present" | "create"; throws when it is not safe to create. */
export async function decideSecret(o) {
  for (const t of o.tables) if (!/^[a-z_][a-z0-9_]*$/.test(t)) throw new Error(`Not a table name: ${t}`);
  const auth = { Authorization: `Bearer ${o.token}` };
  const { status, body } = await call(
    o.fetch,
    `${API}/accounts/${o.accountId}/workers/scripts/${encodeURIComponent(o.worker)}/secrets`,
    { headers: auth },
  );
  if (body?.success === true && Array.isArray(body.result)) {
    if (body.result.some((s) => s?.name === o.secret)) return "present";
  } else {
    const codes = Array.isArray(body?.errors) ? body.errors.map((e) => e?.code) : [];
    const workerMissing = status === 404 && codes.length > 0 && codes.every((c) => c === 10007);
    if (!workerMissing)
      throw new Error(
        `Could not read the secret names of ${o.worker} (HTTP ${status}, codes ${codes.join(",") || "none"}). Stopping: nothing was created.`,
      );
  }
  for (const table of o.tables) {
    const exists = await count(
      o,
      "SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = ?",
      [table],
    );
    if (exists === 0) continue;
    const rows = await count(o, `SELECT COUNT(*) AS n FROM ${table}`, []);
    if (rows > 0)
      throw new Error(
        `${o.secret} is missing on ${o.worker}, but existing data found (${rows} row(s) in ${table}): the secret must be restored, not created. Set it by hand with the old value.`,
      );
  }
  return "create";
}

async function main([configPath, secret, binding, ...tables]) {
  const token = process.env.CLOUDFLARE_API_TOKEN;
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  if (!configPath || !secret || !binding || !tables.length || !token || !accountId) {
    console.error(
      "Usage: release-secret.mjs <wrangler.jsonc> <SECRET> <DB_BINDING> <table...> (with the Cloudflare env)",
    );
    process.exit(2);
  }
  const { worker, databaseId } = readProductionConfig(readFileSync(configPath, "utf8"), binding);
  try {
    console.log(await decideSecret({ accountId, token, worker, databaseId, secret, tables, fetch }));
  } catch (e) {
    console.error(`::error::${e.message}`);
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  main(process.argv.slice(2));
