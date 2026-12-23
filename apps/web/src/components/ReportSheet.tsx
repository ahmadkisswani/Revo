import { REPORT_REASONS, type ReportInput } from "@revo/contracts";
import { useState } from "react";
import { useReport } from "../api/reports";
import { useI18n } from "../i18n";

type Target = Pick<ReportInput, "kind" | "targetId" | "parentId">;

/** Asks why something breaks the rules and sends the report (ADR 0031). */
export function ReportSheet({ target, onClose }: { target: Target; onClose: () => void }) {
  const { t } = useI18n();
  const report = useReport();
  const [reason, setReason] = useState<ReportInput["reason"] | null>(null);
  const [note, setNote] = useState("");

  return (
    <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="report-title">
      <button type="button" className="sheet__backdrop" aria-hidden="true" tabIndex={-1} onClick={onClose} />
      <div className="sheet__panel">
        {report.isSuccess ? (
          <>
            <h2 id="report-title" className="sheet__title">
              {t("report.thanks")}
            </h2>
            <p>{t("report.thanksText")}</p>
            <button type="button" className="button button--block" onClick={onClose}>
              {t("app.done")}
            </button>
          </>
        ) : (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (reason) report.mutate({ ...target, reason, note: note.trim() || undefined });
            }}
          >
            <h2 id="report-title" className="sheet__title">
              {t(`report.title.${target.kind}`)}
            </h2>
            <fieldset className="report__reasons">
              <legend>{t("report.why")}</legend>
              {REPORT_REASONS.map((r) => (
                <label key={r} className="report__reason">
                  <input
                    type="radio"
                    name="reason"
                    value={r}
                    checked={reason === r}
                    onChange={() => setReason(r)}
                  />
                  {t(`report.reason.${r}`)}
                </label>
              ))}
            </fieldset>
            <label className="field">
              <span className="field__label">{t("report.note")}</span>
              <textarea
                maxLength={500}
                rows={2}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                dir="auto"
              />
            </label>
            {report.isError && <p className="notice">{t("report.failed")}</p>}
            <button
              type="submit"
              className="button button--danger button--block"
              disabled={!reason || report.isPending}
            >
              {t("report.send")}
            </button>
            <button type="button" className="button button--quiet button--block" onClick={onClose}>
              {t("app.cancel")}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
