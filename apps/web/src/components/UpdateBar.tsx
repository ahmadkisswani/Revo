import { useEffect, useState } from "react";
import { useI18n } from "../i18n";

const EVERY = 10 * 60_000;
const AT_MOST = 60_000;

/**
 * "A new version of Revo is ready" (after a deploy). An open app keeps its old code until it is
 * reloaded, so it asks /version.json when it comes back to the screen and every 10 minutes, and
 * offers one tap to refresh. Never reloads by itself: someone may be typing.
 */
export function UpdateBar() {
  const { t } = useI18n();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    // Tests and the development server have no build id worth checking.
    if (typeof __REVO_BUILD__ === "undefined" || import.meta.env.DEV) return;
    let last = 0;
    const check = async () => {
      if (document.visibilityState !== "visible" || Date.now() - last < AT_MOST) return;
      last = Date.now();
      try {
        const res = await fetch("/version.json", { cache: "no-store" });
        const { build } = (await res.json()) as { build?: string };
        if (build && build !== __REVO_BUILD__) setReady(true);
      } catch {
        // Offline: try again later.
      }
    };
    const timer = setInterval(check, EVERY);
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    void check();
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("focus", check);
    };
  }, []);

  if (!ready) return null;
  return (
    <div className="update-bar" role="status">
      <span>{t("update.ready")}</span>
      <button type="button" className="button button--signal button--small" onClick={() => location.reload()}>
        {t("update.refresh")}
      </button>
    </div>
  );
}
