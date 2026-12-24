import { useState } from "react";
import { WELCOME_BACK } from "../api/session";
import { useI18n } from "../i18n";

/** Once, after a sign-in that cancelled a deletion (ADR 0043). */
export function WelcomeBack() {
  const { t } = useI18n();
  const [show, setShow] = useState(() => {
    try {
      return sessionStorage.getItem(WELCOME_BACK) === "1";
    } catch {
      return false;
    }
  });
  if (!show) return null;
  const close = () => {
    try {
      sessionStorage.removeItem(WELCOME_BACK);
    } catch {
      // nothing to forget
    }
    setShow(false);
  };
  return (
    <div className="update-bar" role="status">
      <span>{t("deleteAccount.welcomeBack")}</span>
      <button type="button" className="button button--soft button--small" onClick={close}>
        {t("deleteAccount.ok")}
      </button>
    </div>
  );
}
