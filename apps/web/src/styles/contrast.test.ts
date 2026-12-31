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

type RGBA = [number, number, number, number];

/** A token's colour as [r, g, b, alpha]; follows var() (and stops on a loop). */
function colour(theme: Record<string, string>, name: string): RGBA {
  let value = theme[name];
  const seen = new Set([name]);
  while (value?.startsWith("var(")) {
    const next = value.slice(4, -1).trim();
    if (seen.has(next)) throw new Error(`${name}: var() loop through ${next}`);
    seen.add(next);
    value = theme[next];
  }
  const short = value?.match(/^#([0-9a-f]{3})$/i);
  if (short) value = `#${[...short[1]!].map((c) => c + c).join("")}`;
  const long = value?.match(/^#([0-9a-f]{6})([0-9a-f]{2})?$/i);
  if (long) {
    const n = (i: number) => parseInt(long[1]!.slice(i, i + 2), 16);
    return [n(0), n(2), n(4), long[2] ? parseInt(long[2], 16) / 255 : 1];
  }
  const rgb = value?.match(/^rgb\(\s*(\d+)\s+(\d+)\s+(\d+)\s*(?:\/\s*([\d.]+)(%?))?\s*\)$/);
  if (rgb) {
    const alpha = rgb[4] === undefined ? 1 : Number(rgb[4]) / (rgb[5] ? 100 : 1);
    return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3]), alpha];
  }
  throw new Error(`${name} is not a colour this test can read: ${value}`);
}

/** A see-through colour painted over a solid one. */
function over([r, g, b, a]: RGBA, [br, bg, bb]: RGBA): RGBA {
  return [r * a + br * (1 - a), g * a + bg * (1 - a), b * a + bb * (1 - a), 1];
}

function luminance([r, g, b]: RGBA) {
  const [lr, lg, lb] = [r, g, b].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * lr! + 0.7152 * lg! + 0.0722 * lb!;
}

/** Contrast of text on a background; see-through backgrounds sit on `base` (default --paper). */
function contrast(theme: Record<string, string>, text: string, bg: string, base = "--paper") {
  const ground = over(colour(theme, bg), colour(theme, base));
  const ink = over(colour(theme, text), ground);
  const [hi, lo] = [luminance(ink), luminance(ground)].sort((x, y) => y - x);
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
  ["--ink", "--paper-hover"],
  ["--muted", "--paper-hover"],
  ["--signal-ink", "--paper-hover"],
  ["--danger-soft-ink", "--danger-soft"], // error notice
  ["--signal-ink", "--paper-high"], // avatar initials
  ["--on-signal", "--signal"],
  ["--on-danger", "--danger-strong"],
  ["--on-success", "--success-strong"],
  ["--fixed-black", "--fixed-white"],
  ["--fixed-grey", "--fixed-white"],
];
/** Icons and bars: 3:1. */
const ICONS: [string, string][] = SURFACES.map((bg) => ["--signal", bg]);
/** Words on see-through chips over photos: checked over a white photo (the worst case). */
const ON_PHOTO: [string, string][] = [["--on-photo", "--photo-chip"]];

describe.each(Object.entries(themes))("%s theme contrast", (_name, theme) => {
  it.each(TEXT)("text %s on %s is at least 4.5:1", (text, bg) => {
    expect(contrast(theme, text, bg)).toBeGreaterThanOrEqual(4.5);
  });
  it.each(ICONS)("icon %s on %s is at least 3:1", (icon, bg) => {
    expect(contrast(theme, icon, bg)).toBeGreaterThanOrEqual(3);
  });
  it.each(ON_PHOTO)("text %s on %s over a white photo is at least 4.5:1", (text, bg) => {
    expect(contrast(theme, text, bg, "--fixed-white")).toBeGreaterThanOrEqual(4.5);
  });
  it("finds see-through colours and var() loops", () => {
    // White on half-black over white is white on grey: about 4:1.
    const grey = contrast({ "--a": "#fff", "--b": "rgb(0 0 0 / 0.5)", "--p": "#fff" }, "--a", "--b", "--p");
    expect(grey).toBeGreaterThan(3.5);
    expect(grey).toBeLessThan(4.5);
    expect(() => colour({ "--x": "var(--y)", "--y": "var(--x)" }, "--x")).toThrow(/loop/);
  });
});

describe("language switch", () => {
  it("draws the option not chosen in a text colour that passes on every surface", () => {
    const css = readFileSync(join(__dirname, "components.css"), "utf8");
    const rule = css.match(/\.lang--compact \.lang__option \{([^}]*)\}/)?.[1] ?? "";
    const text = rule.match(/(?:^|\s)color:\s*var\((--[a-z-]+)\)/)?.[1];
    expect(["--ink", "--ink-soft", "--muted"]).toContain(text);
    for (const theme of Object.values(themes)) {
      for (const bg of SURFACES) expect(contrast(theme, text!, bg)).toBeGreaterThanOrEqual(4.5);
    }
  });
});
