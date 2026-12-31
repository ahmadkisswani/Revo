#!/usr/bin/env node
// Migrations only add (tables, columns, indexes). This fails if a migration file deletes
// anything: DROP (DROP TABLE, DROP INDEX, ALTER TABLE ... DROP COLUMN), DELETE FROM without a
// WHERE, TRUNCATE, or ALTER TABLE ... RENAME. It runs in CI and before every production release.
//
// Usage: node scripts/migration-guard.mjs [folder ...]   (default: every apps/*/migrations)
//
// One old file broke the rule before the rule existed (it rebuilt the alerts table, keeping its
// rows). It is allowed only with its exact content: changing it fails too.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const reviewed = {
  "apps/alerts/migrations/0002_replies_and_mentions.sql":
    "553dc77028795ed42783789a0caf0e5118d50d88ea8d1db88d86729e41fe9b12",
};

function sqlFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sqlFiles(path);
    return name.endsWith(".sql") ? [path] : [];
  });
}

/** The problems in one file's SQL (empty when it only adds). */
export function problems(sql) {
  const code = sql
    .replace(/'(?:[^']|'')*'/g, "''") // text values cannot trigger a match
    .replace(/--[^\n]*/g, " ")
    .replace(/\/\*[\s\S]*?\*\//g, " ");
  const found = [];
  for (const raw of code.split(";")) {
    const s = raw.replace(/\s+/g, " ").trim().toUpperCase();
    if (!s) continue;
    const short = s.slice(0, 80);
    if (/\bDROP\b/.test(s)) found.push(`DROP: ${short}`);
    if (/\bTRUNCATE\b/.test(s)) found.push(`TRUNCATE: ${short}`);
    if (/\bALTER TABLE\b.*\bRENAME\b/.test(s)) found.push(`RENAME: ${short}`);
    const del = s.match(/\bDELETE FROM\b.*/);
    if (del && !/\bWHERE\b/.test(del[0])) found.push(`DELETE FROM without WHERE: ${short}`);
  }
  return found;
}

const args = process.argv.slice(2);
const dirs = args.length
  ? args
  : readdirSync(join(root, "apps"))
      .map((app) => join(root, "apps", app, "migrations"))
      .filter((dir) => {
        try {
          return statSync(dir).isDirectory();
        } catch {
          return false;
        }
      });

let bad = 0;
let count = 0;
for (const dir of dirs) {
  for (const file of sqlFiles(dir)) {
    count++;
    const name = relative(root, file);
    const text = readFileSync(file, "utf8");
    if (reviewed[name]) {
      const hash = createHash("sha256").update(text).digest("hex");
      if (hash !== reviewed[name]) {
        console.error(`::error file=${name}::This migration was already applied; it must not change.`);
        bad++;
      }
      continue;
    }
    for (const p of problems(text)) {
      console.error(`::error file=${name}::Migrations may only add. Found ${p}`);
      bad++;
    }
  }
}
if (bad) {
  console.error(`${bad} problem(s). Write a new migration that only adds instead.`);
  process.exit(1);
}
console.log(`${count} migration file(s) checked: they only add.`);
