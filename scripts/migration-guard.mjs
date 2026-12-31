#!/usr/bin/env node
// Migrations only add (tables, columns, indexes, triggers). This fails if a migration can lose
// or overwrite data: DROP (also ALTER TABLE ... DROP COLUMN), TRUNCATE, RENAME, DELETE FROM
// without WHERE, UPDATE ... SET without WHERE, REPLACE INTO / INSERT OR REPLACE / ON CONFLICT
// REPLACE. It runs in CI and before every production release (ADR 0085).
//
// Usage: node scripts/migration-guard.mjs [--root <repo>] [folder ...]
//   default folders: every <repo>/apps/*/migrations (repo = --root, or this script's repo)
//
// One old file broke the rule before the rule existed (it rebuilt the alerts table, keeping its
// rows). It is allowed only with its exact content: changing it fails too.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const reviewed = {
  "apps/alerts/migrations/0002_replies_and_mentions.sql":
    "553dc77028795ed42783789a0caf0e5118d50d88ea8d1db88d86729e41fe9b12",
};

/**
 * One left-to-right scan: text values, quoted names and comments are skipped in the order they
 * appear, so a quote inside a comment (or a comment sign inside a text) cannot hide anything.
 * Returns the statements as lists of upper-case words (quoted names become "NAME").
 */
export function statements(sql) {
  const out = [];
  let words = [];
  let i = 0;
  const end = (close, from) => {
    const at = sql.indexOf(close, from);
    return at === -1 ? sql.length : at + close.length;
  };
  while (i < sql.length) {
    const c = sql[i];
    const next = sql[i + 1];
    if (c === "-" && next === "-") i = end("\n", i + 2);
    else if (c === "/" && next === "*") i = end("*/", i + 2);
    else if (c === "'" || c === '"' || c === "`" || c === "[") {
      const close = c === "[" ? "]" : c;
      let j = i + 1;
      for (;;) {
        const at = sql.indexOf(close, j);
        if (at === -1) {
          j = sql.length;
          break;
        }
        if (close !== "]" && sql[at + 1] === close)
          j = at + 2; // '' inside a text
        else {
          j = at + 1;
          break;
        }
      }
      words.push(c === "'" ? "TEXT" : "NAME");
      i = j;
    } else if (c === ";") {
      if (words.length) out.push(words);
      words = [];
      i++;
    } else if (/[A-Za-z_]/.test(c)) {
      let j = i + 1;
      while (j < sql.length && /[A-Za-z0-9_$]/.test(sql[j])) j++;
      words.push(sql.slice(i, j).toUpperCase());
      i = j;
    } else i++;
  }
  if (words.length) out.push(words);
  return out;
}

/** The problems in one file's SQL (empty when it only adds). */
export function problems(sql) {
  const found = [];
  for (const w of statements(sql)) {
    const short = w.slice(0, 12).join(" ");
    const has = (word, from = 0) => w.indexOf(word, from) !== -1;
    for (const word of ["DROP", "TRUNCATE", "RENAME"]) if (has(word)) found.push(`${word}: ${short}`);
    w.forEach((word, k) => {
      const prev = w[k - 1];
      if (word === "REPLACE" && (w[k + 1] === "INTO" || prev === "OR" || prev === "CONFLICT"))
        found.push(`REPLACE: ${short}`);
      // DELETE FROM ... (not "ON DELETE CASCADE" or "AFTER DELETE ON" in a trigger).
      if (word === "DELETE" && w[k + 1] === "FROM" && !has("WHERE", k))
        found.push(`DELETE FROM without WHERE: ${short}`);
      // UPDATE <table> SET ... (not "ON UPDATE", "DO UPDATE SET" of an upsert, or a trigger's
      // "AFTER UPDATE OF col ON t").
      if (word === "UPDATE" && !["ON", "DO", "AFTER", "BEFORE", "OF"].includes(prev)) {
        const set = w.indexOf("SET", k);
        if (set !== -1 && set <= k + 6 && !has("WHERE", set)) found.push(`UPDATE without WHERE: ${short}`);
      }
    });
  }
  return found;
}

function sqlFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sqlFiles(path);
    return name.endsWith(".sql") ? [path] : [];
  });
}

function main(argv) {
  let root = fileURLToPath(new URL("..", import.meta.url));
  const args = [...argv];
  const r = args.indexOf("--root");
  if (r !== -1) {
    root = resolve(args[r + 1]);
    args.splice(r, 2);
  }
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
  if (!count) {
    console.error("No migration files found.");
    process.exit(1);
  }
  console.log(`${count} migration file(s) checked: they only add.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  main(process.argv.slice(2));
