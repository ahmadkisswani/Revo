#!/usr/bin/env node
/**
 * Changes config/site.json (ADR 0084): Revo's company name, contact email, public address and
 * API address for one environment. Used by the "Change site settings" workflow; works locally too:
 *
 *   SITE_ENV=staging CONTACT_EMAIL=team@revo.example node scripts/site-settings.mjs
 *
 * Empty values keep what is there. Checks every value and fails without writing on a bad one.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { SITE_RULES } from "../packages/contracts/src/site-rules.mjs";

const file = join(dirname(fileURLToPath(import.meta.url)), "..", "config", "site.json");

export { isEmail, isHttpsOrigin } from "../packages/contracts/src/site-rules.mjs";

/** The file with the changes applied; throws with a plain message on a bad value. */
export function applyChanges(site, env, changes) {
  if (!["staging", "production"].includes(env))
    throw new Error(`Environment must be staging or production, not "${env}".`);
  const next = { ...site[env] };
  for (const [key, rule] of Object.entries(SITE_RULES)) {
    const value = (changes[key] ?? "").trim();
    if (!value) continue;
    if (!rule.check(value)) throw new Error(`${key}: "${value}" is not ${rule.what}.`);
    next[key] = value;
  }
  return { ...site, [env]: next };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const site = JSON.parse(readFileSync(file, "utf8"));
  try {
    const next = applyChanges(site, process.env.SITE_ENV ?? "", {
      companyName: process.env.COMPANY_NAME,
      contactEmail: process.env.CONTACT_EMAIL,
      publicOrigin: process.env.PUBLIC_ORIGIN,
      apiOrigin: process.env.API_ORIGIN,
    });
    writeFileSync(file, JSON.stringify(next, null, 2) + "\n");
    console.log(JSON.stringify(next[process.env.SITE_ENV], null, 2));
  } catch (error) {
    console.error(String(error.message ?? error));
    process.exit(1);
  }
}
