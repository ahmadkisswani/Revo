import { MIN_AGE } from "@revo/contracts";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useSaveDetails } from "../api/people";
import { useI18n } from "../i18n";
import { onAskBirthYear } from "../lib/askDetails";

/**
 * The small sheet that asks for a birth year at the moment a feature needs it (selling,
 * messaging someone new); after Save, what the person was doing carries on by itself (ADR 0039).
 */
export function BirthYearPrompt() {
  const { t } = useI18n();
  const save = useSaveDetails();
  const [ask, setAsk] = useState<{ resolve: (saved: boolean) => void } | null>(null);
  const [year, setYear] = useState("");
  useEffect(() => onAskBirthYear(setAsk), []);
  if (!ask) return null;
  const lastYear = new Date().getFullYear() - MIN_AGE;
  const years = Array.from({ length: lastYear - 1929 }, (_, i) => lastYear - i);
  const cancel = () => ask.resolve(false);

  return createPortal(
    <div className="share" role="dialog" aria-modal="true" aria-labelledby="birth-year-title">
      <button type="button" className="share__backdrop" aria-label={t("app.close")} onClick={cancel} />
      <form
        className="share__panel"
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate({ birthYear: Number(year) }, { onSuccess: () => ask.resolve(true) });
        }}
      >
        <span className="share__grip" aria-hidden="true" />
        <h2 id="birth-year-title" className="share__title">
          {t("details.askTitle")}
        </h2>
        <p className="field__hint">{t("details.askText")}</p>
        <div className="field">
          <label className="field__label" htmlFor="ask-year">
            {t("details.birthYearLabel")}
          </label>
          <select
            id="ask-year"
            className="field__input"
            value={year}
            onChange={(e) => setYear(e.target.value)}
            required
          >
            <option value="">{t("details.chooseYear")}</option>
            {years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </div>
        {save.isError && (
          <p className="field__error" role="alert">
            {t("error.generic")}
          </p>
        )}
        <button
          type="submit"
          className="button button--signal button--block"
          disabled={!year || save.isPending}
        >
          {t("details.askSave")}
        </button>
        <button type="button" className="button button--quiet button--block" onClick={cancel}>
          {t("details.askLater")}
        </button>
      </form>
    </div>,
    document.body,
  );
}
