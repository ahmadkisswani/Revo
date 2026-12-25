/**
 * Contrast of the colour tokens (ADR 0072), in both themes, computed from tokens.css.
 * Text needs 4.5:1 (WCAG AA), icons and large marks 3:1.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(join(__dirname, "tokens.css"), "utf8");

function block(selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  const body = css.slice(start, css.indexOf("}", start));
  const out: Record<string, string> = {};
  for (const m of body.matchAll(/(--[a-z0-9-]+):\s*([^;]+);/g)) out[m[1]!] = m[2]!.trim();
  return out;
}

const dark = block(":root");
const themes = { dark, light: { ...dark, ...block(':root[data-theme="light"]') } };

function hex(theme: Record<string, string>, name: string): string {
  let value = theme[name];
  for (let i = 0; value?.startsWith("var("); i++) value = theme[value.slice(4, -1)];
  if (!value || !/^#[0-9a-f]{3,6}$/i.test(value)) throw new Error(`${name} is not a hex colour: ${value}`);
  return value.length === 4 ? `#${[...value.slice(1)].map((c) => c + c).join("")}` : value;
}

function luminance(colour: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(colour.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function ratio(a: string, b: string) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

const SURFACES = ["--paper", "--paper-raised", "--bar"];
/** [text, background] pairs that must reach 4.5:1. */
const TEXT: [string, string][] = [
  ...["--ink", "--ink-soft", "--muted", "--signal-ink", "--danger", "--success"].flatMap((text) =>
    SURFACES.map((bg) => [text, bg] as [string, string]),
  ),
  ["--ink", "--paper-high"],
  ["--muted", "--paper-high"],
  ["--signal-ink", "--paper-high"], // avatar initials
  ["--on-signal", "--signal"],
  ["--on-danger", "--danger-strong"],
  ["--on-success", "--success-strong"],
  ["--fixed-black", "--fixed-white"],
  ["--fixed-grey", "--fixed-white"],
];
/** Icons and bars: 3:1. */
const ICONS: [string, string][] = SURFACES.map((bg) => ["--signal", bg]);

describe.each(Object.entries(themes))("%s theme contrast", (_name, theme) => {
  it.each(TEXT)("text %s on %s is at least 4.5:1", (text, bg) => {
    expect(ratio(hex(theme, text), hex(theme, bg))).toBeGreaterThanOrEqual(4.5);
  });
  it.each(ICONS)("icon %s on %s is at least 3:1", (icon, bg) => {
    expect(ratio(hex(theme, icon), hex(theme, bg))).toBeGreaterThanOrEqual(3);
  });
});
