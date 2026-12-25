import { usePublicLinks, useSetPublicLinks } from "../api/public";
import { useI18n } from "../i18n";
import "../styles/public.css";

/**
 * Settings › Shared links (ADR 0073): may people without Revo open my shared posts, listings and
 * profile? Off until I say yes; the server saves each answer with its time.
 */
export function PublicLinksPanel() {
  const { t, language } = useI18n();
  const setting = usePublicLinks();
  const save = useSetPublicLinks();
  const allowed = setting.data?.allowed ?? false;
  const decidedAt = setting.data?.decidedAt;
  return (
    <div className="public-setting">
      <p className="public-setting__text">{t("links.text")}</p>
      <label className="public-setting__row">
        <span>{t("links.toggle")}</span>
        <input
          type="checkbox"
          role="switch"
          checked={allowed}
          disabled={!setting.data || save.isPending}
          onChange={(event) => save.mutate(event.target.checked)}
        />
      </label>
      {decidedAt && (
        <p className="field__hint">
          {t("links.since").replace(
            "{date}",
            new Intl.DateTimeFormat(language === "ar" ? "ar-JO-u-nu-latn" : "en", {
              dateStyle: "medium",
            }).format(new Date(decidedAt)),
          )}
        </p>
      )}
    </div>
  );
}

/** The one-time question for people who were never asked (accounts from before, Google sign-up). */
export function PublicLinksAsk() {
  const { t } = useI18n();
  const setting = usePublicLinks();
  const save = useSetPublicLinks();
  if (!setting.data?.askNow) return null;
  return (
    <section className="public-ask" aria-labelledby="public-ask-title">
      <h2 id="public-ask-title" className="public-ask__title">
        {t("links.askTitle")}
      </h2>
      <p className="public-ask__text">{t("links.askText")}</p>
      <div className="public-ask__actions">
        <button
          type="button"
          className="button button--primary"
          disabled={save.isPending}
          onClick={() => save.mutate(true)}
        >
          {t("links.yes")}
        </button>
        <button type="button" className="button" disabled={save.isPending} onClick={() => save.mutate(false)}>
          {t("links.notNow")}
        </button>
      </div>
    </section>
  );
}
