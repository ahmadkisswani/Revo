/**
 * Helpers for mixed Arabic and Latin text (ADR 0071). The page has one direction; each piece of
 * text a person wrote (a name, a comment, a message, a #tag) is drawn as its own "island" so the
 * page can't reorder it, and the island takes the direction of the text's first letter — the same
 * rule browsers use for dir="auto".
 */

/** Arabic, Hebrew, Syriac, Thaana and N'Ko letters, and the Arabic presentation forms. */
const RTL_LETTER = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/;
const LETTER = /\p{L}/u;

/** The direction of the first letter, or undefined when there is no letter (numbers, emoji). */
export function textDir(text: string): "ltr" | "rtl" | undefined {
  for (const char of text) {
    if (RTL_LETTER.test(char)) return "rtl";
    if (LETTER.test(char)) return "ltr";
  }
  return undefined;
}

/**
 * Text in quote marks that fit its direction: “…” for left-to-right text, «…» for Arabic. The
 * browser mirrors « and » in right-to-left text, so they always point outwards. (“ and ” are not
 * mirrored: an Arabic comment in “…” shows its marks the wrong way round.)
 */
export function quoted(text: string): { dir: "ltr" | "rtl" | undefined; text: string } {
  const dir = textDir(text);
  return { dir, text: dir === "rtl" ? `«${text}»` : `“${text}”` };
}
