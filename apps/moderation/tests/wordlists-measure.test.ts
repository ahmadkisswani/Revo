import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { findListedWord } from "../src/wordlists";
import { hasBadWords } from "../src/words";

/**
 * Measures the word lists on research datasets that Revo may not ship (ADR 0070). Their licences
 * are research-only or unclear, so their data is never committed: download them yourself and set
 * WORDLIST_EVAL_DIR to the folder, e.g.
 *   WORDLIST_EVAL_DIR=/tmp/wl-research npx vitest run tests/wordlists-measure.test.ts
 * Expected files (any that are missing are skipped):
 *   osact/OSACT2020-sharedTask-train.txt, osact/OSACT2020-sharedTask-dev.txt (tweet, OFF/NOT_OFF, HS)
 *   L-HSAB (Tweet, normal/abusive/hate)
 *   olid-training-v1.0.tsv (English OLID: id, tweet, OFF/NOT)
 * Numbers go to WORDLIST_EVAL_OUT (a JSON file) when it is set.
 */
const DIR = process.env.WORDLIST_EVAL_DIR;

interface Row {
  text: string;
  offensive: boolean;
}

function osact(file: string): Row[] {
  return readFileSync(file, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => line.split("\t"))
    .map(([text, label]) => ({ text: text.replaceAll("<LF>", "\n"), offensive: label === "OFF" }));
}

function lhsab(file: string): Row[] {
  return readFileSync(file, "utf8")
    .split("\n")
    .slice(1)
    .map((line) => line.split("\t"))
    .filter((cells) => cells.length >= 2 && ["normal", "abusive", "hate"].includes(cells[1].trim()))
    .map(([text, label]) => ({ text, offensive: label.trim() !== "normal" }));
}

function olid(file: string): Row[] {
  return readFileSync(file, "utf8")
    .split("\n")
    .slice(1)
    .map((line) => line.split("\t"))
    .filter((cells) => cells.length >= 3)
    .map(([, text, label]) => ({ text, offensive: label === "OFF" }));
}

function score(rows: Row[], flags: (text: string) => boolean) {
  let tp = 0;
  let fp = 0;
  const offensive = rows.filter((row) => row.offensive).length;
  for (const row of rows) {
    if (!flags(row.text)) continue;
    if (row.offensive) tp++;
    else fp++;
  }
  const clean = rows.length - offensive;
  return {
    rows: rows.length,
    offensive,
    caught: tp,
    recall: +(tp / offensive).toFixed(3),
    precision: +(tp / Math.max(1, tp + fp)).toFixed(3),
    cleanFlagged: fp,
    falsePositiveRate: +(fp / clean).toFixed(4),
  };
}

const stops = (text: string) => {
  const found = findListedWord(text);
  return found !== null && (found.severity === "strong" || (found.category === "insult" && found.aimed));
};
const anyListed = (text: string) => findListedWord(text) !== null;

describe.skipIf(!DIR)("the word lists on research datasets (local only)", () => {
  it("measures precision and recall", () => {
    const sets: Record<string, Row[]> = {};
    const train = join(DIR!, "osact/OSACT2020-sharedTask-train.txt");
    const dev = join(DIR!, "osact/OSACT2020-sharedTask-dev.txt");
    if (existsSync(train)) sets.osact2020 = [...osact(train), ...(existsSync(dev) ? osact(dev) : [])];
    if (existsSync(join(DIR!, "L-HSAB"))) sets.lhsab = lhsab(join(DIR!, "L-HSAB"));
    if (existsSync(join(DIR!, "olid-training-v1.0.tsv")))
      sets.olid = olid(join(DIR!, "olid-training-v1.0.tsv"));
    const results: Record<string, unknown> = {};
    for (const [name, rows] of Object.entries(sets)) {
      results[name] = {
        oldList: score(rows, hasBadWords),
        newListsStop: score(rows, stops),
        newListsAnyWord: score(rows, anyListed),
        together: score(rows, (text) => hasBadWords(text) || stops(text)),
      };
    }
    if (process.env.WORDLIST_EVAL_OUT)
      writeFileSync(process.env.WORDLIST_EVAL_OUT, JSON.stringify(results, null, 2));
    console.info(JSON.stringify(results, null, 2));
    expect(Object.keys(results).length).toBeGreaterThan(0);
  }, 120_000);
});
