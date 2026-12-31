/**
 * The rules for config/site.json values (ADR 0084), in plain JavaScript with no packages, so the
 * contracts (site.ts), the "Change site settings" script and the CI check all use the same ones.
 * Values end up inside generated Dart and HTML, so they refuse control characters, quotes,
 * backslashes, "$" and angle brackets.
 */

/* global URL */
/** @param {string} value */
const unsafe = (value) =>
  [...value].some((ch) => ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127 || "'\"`\\$<>".includes(ch));

/** @param {string} value */
export function isHttpsOrigin(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.origin === value && !unsafe(value);
  } catch {
    return false;
  }
}

/** @param {string} value */
export const isEmail = (value) =>
  value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && !unsafe(value);

/** @param {string} value */
export const isCompanyName = (value) =>
  value.trim() === value && value.length >= 1 && value.length <= 80 && !unsafe(value);

/** What each field must be, in words for an error message. */
export const SITE_RULES = {
  companyName: { check: isCompanyName, what: "a name of 1 to 80 letters, without quotes, $, \\, < or >" },
  contactEmail: { check: isEmail, what: "an email address" },
  publicOrigin: {
    check: isHttpsOrigin,
    what: "an https address with no path or trailing slash, like https://revo.example",
  },
  apiOrigin: {
    check: isHttpsOrigin,
    what: "an https address with no path or trailing slash, like https://revo.example",
  },
};
