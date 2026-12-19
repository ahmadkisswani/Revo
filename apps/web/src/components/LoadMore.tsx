import { useEffect, useRef } from "react";
import { useI18n } from "../i18n";

interface Props {
  hasMore: boolean;
  loading: boolean;
  onMore: () => unknown;
}

/**
 * Loads the next group by itself when you scroll near the end of a list, about two screens
 * ahead, so new posts are ready before you get there (like other social apps). The button stays
 * for keyboards, screen readers and browsers without IntersectionObserver.
 */
export function LoadMore({ hasMore, loading, onMore }: Props) {
  const { t } = useI18n();
  const marker = useRef<HTMLDivElement>(null);
  const latest = useRef({ hasMore, loading, onMore });
  useEffect(() => {
    latest.current = { hasMore, loading, onMore };
  });

  useEffect(() => {
    const element = marker.current;
    if (!element || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        const { hasMore: more, loading: busy, onMore: load } = latest.current;
        if (entries.some((entry) => entry.isIntersecting) && more && !busy) void load();
      },
      { rootMargin: "0px 0px 1600px 0px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [hasMore]);

  if (!hasMore) return null;
  return (
    <div ref={marker} className="load-more">
      <button type="button" className="button button--block" onClick={() => onMore()} disabled={loading}>
        {loading ? t("app.loading") : t("market.more")}
      </button>
    </div>
  );
}
