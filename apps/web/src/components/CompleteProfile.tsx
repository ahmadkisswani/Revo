import { Link } from "react-router";
import { useDetails, useSaveDetails } from "../api/people";
import { useI18n } from "../i18n";

/**
 * A small one-tap card (ADR 0039): shown on Me while country or birth year is missing, until the
 * person adds them or taps Skip. Never blocks anything.
 */
export function CompleteProfile() {
  const { t } = useI18n();
  const details = useDetails();
  const save = useSaveDetails();
  const d = details.data?.details;
  if (!d || d.promptDismissed || (d.country && d.birthYear)) return null;
  return (
    <section className="complete-profile" aria-labelledby="complete-profile-title">
      <div>
        <h2 id="complete-profile-title">{t("details.cardTitle")}</h2>
        <p>{t("details.cardText")}</p>
      </div>
      <div className="complete-profile__actions">
        <Link to="/settings/about" className="button button--signal button--small">
          {t("details.cardAdd")}
        </Link>
        <button
          type="button"
          className="button button--soft button--small"
          disabled={save.isPending}
          onClick={() => save.mutate({ promptDismissed: true })}
        >
          {t("details.cardSkip")}
        </button>
      </div>
    </section>
  );
}
