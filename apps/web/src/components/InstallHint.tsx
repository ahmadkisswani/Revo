import { useEffect, useState, useSyncExternalStore } from "react";
import { useLocation } from "react-router";
import { useI18n } from "../i18n";
import {
  canPromptInstall,
  dismissInstallHint,
  installHintSeen,
  isApple,
  isInstalled,
  isPhone,
  onInstallChange,
  promptInstall,
} from "../lib/install";

/** The Share icon as iPhone shows it, so people recognise it. */
function ShareIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      aria-hidden="true"
    >
      <path d="M12 3v12M8 7l4-4 4 4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M6 11H5v10h14V11h-1" strokeLinecap="round" />
    </svg>
  );
}

/**
 * Shown once, a few seconds after a first visit on a phone, when Revo is not installed yet.
 * "Not now" hides it for good; it never shows on computers or inside the installed app.
 */
export function InstallHint() {
  const { t } = useI18n();
  const promptable = useSyncExternalStore(onInstallChange, canPromptInstall);
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();

  useEffect(() => {
    if (!isPhone() || isInstalled() || installHintSeen()) return;
    // Let the first screen settle before asking.
    const timer = setTimeout(() => setOpen(true), 3000);
    return () => clearTimeout(timer);
  }, []);

  // Not over a message box: it would cover the Send button (chats, market chats, a post's comments).
  const typing = /^\/(chats|inbox|posts)\/[^/]+/.test(pathname);
  if (!open || typing) return null;
  const close = () => {
    dismissInstallHint();
    setOpen(false);
  };

  return (
    <div className="install-hint" role="dialog" aria-modal="false" aria-labelledby="install-title">
      <img src="/icon-192.png" alt="" width="48" height="48" className="install-hint__icon" />
      <div className="install-hint__text">
        <h2 id="install-title">{t("install.title")}</h2>
        {promptable || !isApple() ? (
          <p>{t(promptable ? "install.text" : "install.otherBrowser")}</p>
        ) : (
          <p>
            {t("install.iphone1")} <ShareIcon /> {t("install.iphone2")}
          </p>
        )}
        <div className="row">
          {promptable && (
            <button
              type="button"
              className="button button--primary button--small"
              onClick={async () => {
                await promptInstall();
                close();
              }}
            >
              {t("install.install")}
            </button>
          )}
          <button type="button" className="button button--quiet button--small" onClick={close}>
            {t(promptable ? "install.notNow" : "install.gotIt")}
          </button>
        </div>
      </div>
    </div>
  );
}
