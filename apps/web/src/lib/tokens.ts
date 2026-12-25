/**
 * Reads a design token (styles/tokens.css) for code that can't use CSS, like drawing on a canvas.
 * Returns the fallback when styles are not loaded (tests).
 */
export function tokenValue(name: `--${string}`, fallback = ""): string {
  if (typeof document === "undefined") return fallback;
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}
