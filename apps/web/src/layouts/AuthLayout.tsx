import type { ReactNode } from "react";
import { LegalLinks } from "../components/LegalLinks";
import { useI18n } from "../i18n";

/**
 * Sign-in and sign-up. Phones: just the form. Computers: Revo's promise on one side,
 * the form on the other, so the page uses the screen instead of a phone-sized strip.
 */
export function AuthLayout({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  return (
    <div className="auth">
      <aside className="auth__brand" aria-hidden="true">
        <span className="wordmark">REVO</span>
        <p className="auth__title">
          {t("welcome.title1")}
          <br />
          {t("welcome.title2")}
        </p>
        <p className="auth__text">{t("welcome.text")}</p>
        <div className="stripe" />
      </aside>
      <div className="app-frame auth__panel">
        {children}
        <LegalLinks />
      </div>
    </div>
  );
}
