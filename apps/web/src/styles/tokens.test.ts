/**
 * The design-token guard (ADR 0072): colours, text sizes and corner sizes come from tokens.css.
 * - Style files (other than tokens.css): no raw colours (hex, rgb()/hsl()/hwb()/lab()/lch()/
 *   oklab()/oklch()/color(), CSS colour names), text sizes only as var(--text-*), no px/rem/em
 *   sizes in the `font` shorthand, no px/rem/em corner sizes.
 * - Code (.ts/.tsx, not tests): no colour literals (hex or colour names in fill=, color:, fillStyle
 *   and the like, any quoted 6/8-digit hex, colour functions). Read a token instead (lib/tokens.ts)
 *   or use a class. Short quoted "#e46" alone is allowed: it can be a hashtag. Only Google's logo
 *   keeps its brand colours.
 * Missing a value? Add a token to tokens.css.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const STYLES = __dirname;
const SRC = join(__dirname, "..");
const cssFiles = readdirSync(STYLES).filter((f) => f.endsWith(".css") && f !== "tokens.css");

/** Code files allowed to hold colours: Google's own logo (brand rules). */
const CODE_ALLOWED = new Set(["components/GoogleLogo.tsx"]);

// prettier-ignore
const NAMED_COLOURS = ["aliceblue","antiquewhite","aqua","aquamarine","azure","beige","bisque","black","blanchedalmond","blue","blueviolet","brown","burlywood","cadetblue","chartreuse","chocolate","coral","cornflowerblue","cornsilk","crimson","cyan","darkblue","darkcyan","darkgoldenrod","darkgray","darkgreen","darkgrey","darkkhaki","darkmagenta","darkolivegreen","darkorange","darkorchid","darkred","darksalmon","darkseagreen","darkslateblue","darkslategray","darkslategrey","darkturquoise","darkviolet","deeppink","deepskyblue","dimgray","dimgrey","dodgerblue","firebrick","floralwhite","forestgreen","fuchsia","gainsboro","ghostwhite","gold","goldenrod","gray","green","greenyellow","grey","honeydew","hotpink","indianred","indigo","ivory","khaki","lavender","lavenderblush","lawngreen","lemonchiffon","lightblue","lightcoral","lightcyan","lightgoldenrodyellow","lightgray","lightgreen","lightgrey","lightpink","lightsalmon","lightseagreen","lightskyblue","lightslategray","lightslategrey","lightsteelblue","lightyellow","lime","limegreen","linen","magenta","maroon","mediumaquamarine","mediumblue","mediumorchid","mediumpurple","mediumseagreen","mediumslateblue","mediumspringgreen","mediumturquoise","mediumvioletred","midnightblue","mintcream","mistyrose","moccasin","navajowhite","navy","oldlace","olive","olivedrab","orange","orangered","orchid","palegoldenrod","palegreen","paleturquoise","palevioletred","papayawhip","peachpuff","peru","pink","plum","powderblue","purple","rebeccapurple","red","rosybrown","royalblue","saddlebrown","salmon","sandybrown","seagreen","seashell","sienna","silver","skyblue","slateblue","slategray","slategrey","snow","springgreen","steelblue","tan","teal","thistle","tomato","turquoise","violet","wheat","white","whitesmoke","yellow","yellowgreen"];
const NAMED = new RegExp(`(?<![-\\w])(${NAMED_COLOURS.join("|")})(?![-\\w])`, "i");
const COLOUR_FN = /(?<![-\w])(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(/i;
const HEX = /#[0-9a-f]{3,8}\b/i;
/** Properties whose values are names, not colours. */
const NOT_COLOUR =
  /^(font-family|white-space|content|animation(-name)?|transition(-property)?|grid(-[a-z]+)?|will-change|list-style(-type)?|src|counter-[a-z]+)$/;
const SIZE = /\d*\.?\d+(px|rem|em|pt)\b/;

/** Every "property: value" pair, with its line number; comments, strings and url() removed. */
function declarations(css: string) {
  const blank = (c: string) => c.replace(/[^\n]/g, " ");
  const clean = css
    .replace(/\/\*[\s\S]*?\*\//g, blank)
    .replace(/"[^"\n]*"|'[^'\n]*'/g, blank)
    .replace(/url\([^)]*\)/g, blank);
  const out: { line: number; prop: string; value: string }[] = [];
  for (const m of clean.matchAll(/([a-z-]+)\s*:\s*([^;{}]+);/g)) {
    out.push({ line: clean.slice(0, m.index).split("\n").length, prop: m[1]!, value: m[2]!.trim() });
  }
  return out;
}

function cssProblems(css: string): string[] {
  const found: string[] = [];
  for (const { line, prop, value } of declarations(css)) {
    const where = `line ${line}: ${prop}: ${value}`;
    if (HEX.test(value)) found.push(`raw hex colour, ${where}`);
    if (COLOUR_FN.test(value)) found.push(`raw colour function, ${where}`);
    if (!NOT_COLOUR.test(prop) && NAMED.test(value)) found.push(`named colour, ${where}`);
    if (prop === "font-size" && !/^(var\(--text-[a-z0-9-]+\)|inherit|initial|unset)$/.test(value))
      found.push(`text size must be a --text-* token, ${where}`);
    if (prop === "font" && SIZE.test(value)) found.push(`raw text size in font shorthand, ${where}`);
    if (/^border(-[a-z]+)*-radius$/.test(prop) && SIZE.test(value.replace(/\b0(px|rem|em)\b/g, "0")))
      found.push(`raw corner size, ${where}`);
  }
  return found;
}

const COLOUR_KEY = String.raw`(?:fill|stroke|stopColor|stop-color|color|colour|background(?:Color)?|border(?:Color)?|outline(?:Color)?|shadowColor|fillStyle|strokeStyle|caretColor)`;
/** In a colour place: fill="…", color: "…", ctx.fillStyle = "…", addColorStop(0, "…"). */
const COLOUR_PLACE = (value: string) =>
  new RegExp(String.raw`(${COLOUR_KEY}\s*[=:]\s*\{?\s*|addColorStop\([^,]+,\s*)["'\`]${value}["'\`]`, "i");
const PLACE_HEX = COLOUR_PLACE("#[0-9a-f]{3,8}");
const PLACE_NAMED = COLOUR_PLACE(`(?:${NAMED_COLOURS.join("|")})`);
/** A quoted 6- or 8-digit hex anywhere. Short ones like "#e46" can be hashtags, so only in a colour place. */
const LONG_HEX = /["'`]#(?:[0-9a-f]{6}|[0-9a-f]{8})["'`]/i;
/** "prop: #abc" inside a CSS string. */
const CSS_HEX = /[a-z-]+:\s*#[0-9a-f]{3,8}\b/i;

/** Colour literals in code. */
function codeProblems(code: string): string[] {
  const found: string[] = [];
  code.split("\n").forEach((text, i) => {
    const where = `line ${i + 1}: ${text.trim()}`;
    if (PLACE_HEX.test(text) || LONG_HEX.test(text) || CSS_HEX.test(text))
      found.push(`colour literal, ${where}`);
    else if (PLACE_NAMED.test(text)) found.push(`named colour, ${where}`);
    if (COLOUR_FN.test(text)) found.push(`colour function, ${where}`);
  });
  return found;
}

function codeFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return codeFiles(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) && !name.endsWith(".d.ts") ? [path] : [];
  });
}

describe("design tokens guard: CSS rules", () => {
  it.each([
    ".a { color: #fff; }",
    ".a { background: rgb(0 0 0 / 0.5); }",
    ".a { color: oklch(70% 0.1 30); }",
    ".a { color: hwb(0 0% 0%); }",
    ".a { color: white; }",
    ".a { color: tomato; }",
    ".a { border: 1px solid navy; }",
    ".a { font-size: 14px; }",
    ".a { font-size: 0.9rem; }",
    ".a { font-size: 1.2em; }",
    ".a { font-size: 12pt; }",
    ".a { font: 700 14px/1.4 sans-serif; }",
    ".a { border-radius: 12px; }",
    ".a { border-radius: 0.75rem; }",
    ".a { border-top-left-radius: 4px; }",
    ".a { --my-colour: #123456; }",
  ])("blocks %s", (css) => expect(cssProblems(css)).toHaveLength(1));

  it("allows tokens and plain values", () => {
    const ok = `.a {
      color: var(--ink);
      background: color-mix(in srgb, var(--signal) 20%, transparent);
      font-size: var(--text-m);
      font: inherit;
      border-radius: var(--radius-l) var(--radius-l) 0 0;
      border-radius: 50%;
      white-space: nowrap;
      animation: shimmer 1.2s linear infinite;
      font-family: "Archivo Variable", system-ui;
    }`;
    expect(cssProblems(ok)).toEqual([]);
  });

  it.each(cssFiles)("%s uses tokens only", (file) => {
    expect(cssProblems(readFileSync(join(STYLES, file), "utf8"))).toEqual([]);
  });
});

describe("design tokens guard: code", () => {
  it("blocks colour literals and allows hashtags", () => {
    expect(codeProblems('ctx.fillStyle = "#ffffff";')).toHaveLength(1);
    expect(codeProblems("style={{ background: `rgb(0 0 0 / ${a})` }}")).toHaveLength(1);
    expect(codeProblems('<rect fill="#fff" />')).toHaveLength(1);
    expect(codeProblems('ctx.strokeStyle = "#abc";')).toHaveLength(1);
    expect(codeProblems('const accent = "#ff5b1f";')).toHaveLength(1);
    expect(codeProblems('<path fill="white" />')).toHaveLength(1);
    expect(codeProblems('<circle stroke="black" />')).toHaveLength(1);
    expect(codeProblems("style={{ color: 'tomato' }}")).toHaveLength(1);
    expect(codeProblems('const tag = "#e46 is a hashtag";')).toEqual([]);
    expect(codeProblems('const tag = "#e46";')).toEqual([]);
    expect(codeProblems('tags: ["#cafe", "#bad"]')).toEqual([]);
    expect(codeProblems('<svg fill="none" stroke="currentColor" />')).toEqual([]);
    expect(codeProblems('t("error.tag.invalid") // like #E46.')).toEqual([]);
  });

  const files = codeFiles(SRC)
    .map((path) => relative(SRC, path))
    .filter((path) => !CODE_ALLOWED.has(path));
  it.each(files)("%s has no colour literals", (file) => {
    expect(codeProblems(readFileSync(join(SRC, file), "utf8"))).toEqual([]);
  });
});
