import { useI18n } from "../i18n";

/**
 * A big number, short: 950, 1.2K, 12M (Arabic: ١٫٢ ألف). Below 10,000 it stays exact, so small
 * numbers never lose detail. Hover or a screen reader gets the exact number.
 */
export function Count({ n }: { n: number }) {
  const { language } = useI18n();
  const exact = n.toLocaleString(language);
  const short =
    Math.abs(n) < 10_000
      ? exact
      : new Intl.NumberFormat(language, { notation: "compact", maximumFractionDigits: 1 }).format(n);
  return short === exact ? (
    <>{exact}</>
  ) : (
    <span title={exact} aria-label={exact}>
      {short}
    </span>
  );
}
