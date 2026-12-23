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

/** For lists: "14:05" today, "Yesterday", a weekday this week, else a short date. */
export function listTime(iso: string, language: string, now = new Date()): string {
  const locale = language === "ar" ? "ar-JO-u-nu-latn" : "en";
  const at = new Date(iso);
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const day = 86_400_000;
  if (at.getTime() >= startOfToday)
    return new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit" }).format(at);
  if (at.getTime() >= startOfToday - day)
    return new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(-1, "day");
  if (at.getTime() >= startOfToday - 6 * day)
    return new Intl.DateTimeFormat(locale, { weekday: "short" }).format(at);
  return new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" }).format(at);
}

/** Which part of the alerts list a time belongs to. */
export function dayGroup(iso: string, now = new Date()): "today" | "week" | "earlier" {
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const t = Date.parse(iso);
  if (t >= startOfToday) return "today";
  if (t >= startOfToday - 6 * 86_400_000) return "week";
  return "earlier";
}
