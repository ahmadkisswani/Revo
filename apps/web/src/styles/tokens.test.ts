/**
 * The design-token guard (ADR 0072): outside tokens.css, style files use token names only.
 * No raw colours (hex, rgb(), hsl(), named colours), no px/rem text sizes, no px corner sizes.
 * Add a token to tokens.css instead.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const DIR = join(__dirname);
const files = readdirSync(DIR).filter((f) => f.endsWith(".css") && f !== "tokens.css");

const NAMED = /(?<![-\w])(white|black|red|green|blue|orange|grey|gray|yellow|purple|pink)(?![-\w])/i;

/** Every "property: value" pair, with its line number, comments removed. */
function declarations(css: string) {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "));
  const out: { line: number; prop: string; value: string }[] = [];
  const re = /([a-z-]+)\s*:\s*([^;{}]+);/g;
  for (const m of clean.matchAll(re)) {
    out.push({ line: clean.slice(0, m.index).split("\n").length, prop: m[1]!, value: m[2]!.trim() });
  }
  return out;
}

function problems(css: string): string[] {
  const found: string[] = [];
  for (const { line, prop, value } of declarations(css)) {
    const where = `line ${line}: ${prop}: ${value}`;
    if (/#[0-9a-f]{3,8}\b/i.test(value)) found.push(`raw hex colour, ${where}`);
    if (/\b(rgba?|hsla?)\(/i.test(value)) found.push(`raw rgb()/hsl() colour, ${where}`);
    if (prop !== "white-space" && prop !== "font-family" && NAMED.test(value))
      found.push(`named colour, ${where}`);
    if (prop === "font-size" && /\d(px|rem)\b/.test(value)) found.push(`raw text size, ${where}`);
    if (/^border(-[a-z]+)*-radius$/.test(prop) && /\d+px\b/.test(value.replace(/\b0px\b/g, "0")))
      found.push(`raw corner size, ${where}`);
  }
  return found;
}

describe("design tokens guard", () => {
  it("finds the things it should block", () => {
    expect(problems(".a { color: #fff; }")).toHaveLength(1);
    expect(problems(".a { background: rgb(0 0 0 / 0.5); }")).toHaveLength(1);
    expect(problems(".a { color: white; }")).toHaveLength(1);
    expect(problems(".a { font-size: 14px; }")).toHaveLength(1);
    expect(problems(".a { font-size: 0.9rem; }")).toHaveLength(1);
    expect(problems(".a { border-radius: 12px; }")).toHaveLength(1);
    expect(problems(".a { border-top-left-radius: 4px; }")).toHaveLength(1);
    expect(problems(".a { --my-colour: #123456; }")).toHaveLength(1);
  });

  it("allows tokens and plain values", () => {
    const ok = `.a {
      color: var(--ink);
      background: color-mix(in srgb, var(--signal) 20%, transparent);
      font-size: var(--text-m);
      border-radius: var(--radius-l) var(--radius-l) 0 0;
      border-radius: 50%;
      white-space: nowrap;
    }`;
    expect(problems(ok)).toEqual([]);
  });

  it.each(files)("%s uses tokens only", (file) => {
    expect(problems(readFileSync(join(DIR, file), "utf8"))).toEqual([]);
  });
});
