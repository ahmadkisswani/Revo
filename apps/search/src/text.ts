/**
 * One form for text and queries: lower case, no accents or Arabic vowel marks, one spelling
 * for letters typed many ways (أ إ آ → ا, ة → ه, ى → ي). Both sides use it, so "Ahmed" finds
 * "ahmed" and "سياره" finds "سيارة".
 */
export function normalize(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/\s+/g, " ")
    .trim();
}

/** Words of a query, without anything the word index would read as an operator. */
export function words(query: string): string[] {
  return normalize(query)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .slice(0, 8);
}

/**
 * The word-index query: every word must match, and the last one may be unfinished
 * ("e46 coil" finds "E46 coilovers"), so results appear while typing.
 */
export function ftsQuery(query: string): string | null {
  const list = words(query);
  if (list.length === 0) return null;
  return list
    .map((word, index) => `"${word}"${index === list.length - 1 || word.length <= 3 ? "*" : ""}`)
    .join(" ");
}

/**
 * Reciprocal rank fusion: merges the word results and the meaning results. Something near the
 * top of either list ranks high; something in both ranks highest. No scores need comparing.
 */
export function fuse(lists: string[][], k = 60): string[] {
  const score = new Map<string, number>();
  for (const list of lists) {
    list.forEach((key, rank) => score.set(key, (score.get(key) ?? 0) + 1 / (k + rank + 1)));
  }
  return [...score.entries()].sort((a, b) => b[1] - a[1]).map(([key]) => key);
}
