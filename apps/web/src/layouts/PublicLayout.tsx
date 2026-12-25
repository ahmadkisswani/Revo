import type { ReactNode } from "react";
import { Link, useLocation } from "react-router";
import { LanguageSwitch } from "../components/LanguageSwitch";
import { useI18n } from "../i18n";
import { safeReturnPath } from "../lib/return-to";
import "../styles/public.css";

/**
 * A shared post, listing or profile for someone who is not signed in (ADR 0073): read-only, with
 * a clear "Join Revo / Sign in". Signing up or in brings them back to this same page.
 */
export function PublicLayout({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const { pathname } = useLocation();
  const back = safeReturnPath(pathname);
  const next = back ? `?next=${encodeURIComponent(back)}` : "";
  return (
    <div className="public">
      <header className="public__top">
        <Link to="/" className="wordmark" aria-label={t("welcome.home")}>
          REVO
        </Link>
        <span className="public__top-end">
          <LanguageSwitch compact />
          <Link to={`/sign-in${next}`} className="public__sign-in">
            {t("public.signIn")}
          </Link>
        </span>
      </header>
      <main className="public__main">{children}</main>
      <aside className="public__bar" aria-label={t("public.join")}>
        <p className="public__bar-text">{t("public.bar")}</p>
        <Link to={`/sign-up${next}`} className="button button--primary public__join">
          {t("public.join")}
        </Link>
      </aside>
    </div>
  );
}
