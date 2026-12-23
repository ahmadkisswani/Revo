import { useState } from "react";
import { useInterests, useResetInterests } from "../api/foryou";
import { useI18n } from "../i18n";

/** Settings → Your interests: what Revo thinks you like, and Reset. Only you see it. */
export function Interests() {
  const { t } = useI18n();
  const interests = useInterests();
  const reset = useResetInterests();
  const [confirm, setConfirm] = useState(false);
  const tags = interests.data ?? [];
  return (
    <div className="stack">
      <p className="field__hint">{t("interests.text")}</p>
      {interests.isSuccess && tags.length === 0 && <p>{t("interests.empty")}</p>}
      {tags.length > 0 && (
        <ul className="chips interests" aria-label={t("interests.title")}>
          {tags.map((tag) => (
            <li key={tag} className="chip" dir="auto">
              {tag.replace(/\b\p{L}/gu, (letter) => letter.toUpperCase())}
            </li>
          ))}
        </ul>
      )}
      {reset.isSuccess && (
        <p className="notice" role="status">
          {t("interests.resetDone")}
        </p>
      )}
      {confirm ? (
        <div className="stack">
          <p>{t("interests.resetConfirm")}</p>
          <button
            type="button"
            className="button button--danger"
            disabled={reset.isPending}
            onClick={() => reset.mutate(undefined, { onSettled: () => setConfirm(false) })}
          >
            {t("interests.reset")}
          </button>
          <button type="button" className="button" onClick={() => setConfirm(false)}>
            {t("app.cancel")}
          </button>
        </div>
      ) : (
        <button type="button" className="button" onClick={() => setConfirm(true)}>
          {t("interests.reset")}
        </button>
      )}
    </div>
  );
}
