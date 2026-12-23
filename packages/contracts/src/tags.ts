/**
 * Hashtags (ADR 0038). Shared by the API and the apps, so a tag is found and spelled the same way
 * everywhere. A tag is # followed by letters, numbers or _, in any language, 2 to 40 long, with at
 * least one letter. "#BMW", "#bmw" and "#تـويـوتا" / "#تويوتا" are the same tag.
 */
export const MAX_TAGS_PER_POST = 10;
export const MAX_TAG_CHARS = 40;

// # at the start or after a non-word character (so "a#b" is not a tag), then word characters.
const TAG = /(?<![\p{L}\p{N}_])#([\p{L}\p{M}\p{N}_]+)/gu;
// Arabic stretching (tatweel) and vowel marks don't change the word.
const TATWEEL = /\u0640/g;
const isArabicMark = (mark: string) => mark >= "\u064B" && mark <= "\u0670";

/** The stored spelling of a tag (no #), or null when it isn't a valid tag. */
export function normalizeTag(raw: string): string | null {
  const tag = raw
    .normalize("NFKC")
    .replace(TATWEEL, "")
    .replace(/\p{Mn}/gu, (mark) => (isArabicMark(mark) ? "" : mark))
    .toLowerCase();
  const length = [...tag].length;
  if (length < 2 || length > MAX_TAG_CHARS || !/\p{L}/u.test(tag)) return null;
  return tag;
}

/** The distinct tags in a text, in order, at most MAX_TAGS_PER_POST. */
export function extractTags(text: string | null | undefined): string[] {
  const tags = new Set<string>();
  for (const match of (text ?? "").matchAll(TAG)) {
    const tag = normalizeTag(match[1] ?? "");
    if (tag) tags.add(tag);
    if (tags.size === MAX_TAGS_PER_POST) break;
  }
  return [...tags];
}

/** A text cut into plain parts and tags, for showing tags as links. */
export function splitTags(text: string): { text: string; tag?: string }[] {
  const parts: { text: string; tag?: string }[] = [];
  let at = 0;
  for (const match of text.matchAll(TAG)) {
    const tag = normalizeTag(match[1] ?? "");
    if (!tag) continue;
    if (match.index > at) parts.push({ text: text.slice(at, match.index) });
    parts.push({ text: match[0], tag });
    at = match.index + match[0].length;
  }
  if (at < text.length) parts.push({ text: text.slice(at) });
  return parts;
}

export interface TrendingTag {
  tag: string;
  /** Public posts with this tag in the last 7 days. */
  posts: number;
  /** Different people who used it in the last 7 days. */
  people: number;
}
