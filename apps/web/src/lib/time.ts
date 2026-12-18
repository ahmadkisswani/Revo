/** "5 min", "3 h", "2 d" or a date, in the reader's language. */
export function timeAgo(iso: string, language: string): string {
  const seconds = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  const locale = language === "ar" ? "ar-JO-u-nu-latn" : "en";
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: "auto", style: "short" });
  if (seconds < 60) return relative.format(0, "second");
  if (seconds < 3600) return relative.format(-Math.floor(seconds / 60), "minute");
  if (seconds < 86400) return relative.format(-Math.floor(seconds / 3600), "hour");
  if (seconds < 7 * 86400) return relative.format(-Math.floor(seconds / 86400), "day");
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(new Date(iso));
}
