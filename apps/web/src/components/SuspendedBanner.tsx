import { AppealForm } from "./AppealForm";
import { useSession } from "../api/session";
import { useI18n } from "../i18n";

/** Shown on every screen while the account is suspended (ADR 0016). */
export function SuspendedBanner() {
  const { t, language } = useI18n();
  const { data: user } = useSession();
  const until = user?.suspendedUntil;
  // The server only sends a suspension that has not ended yet.
  if (!until) return null;
  const banned = until.startsWith("9999");
  const date = new Date(until).toLocaleString(language === "ar" ? "ar" : "en", {
    dateStyle: "medium",
    timeStyle: "short",
  });
  return (
    <div className="notice suspended-banner" role="alert">
      <p>{banned ? t("suspended.banned") : t("suspended.until").replace("{date}", date)}</p>
      <AppealForm />
    </div>
  );
}
