import { useState } from "react";
import { ApiRequestError } from "../api/client";
import { useAppeal, useMyAppeal } from "../api/reports";
import { useI18n } from "../i18n";

/**
 * Ask for a review (ADR 0031, 0067): under the suspension banner, or of one decision (a strike or
 * a warning) on the standing page.
 */
export function AppealForm({ decisionId, startOpen = false }: { decisionId?: string; startOpen?: boolean }) {
  const { t } = useI18n();
  const mine = useMyAppeal(true);
  const send = useAppeal();
  const [open, setOpen] = useState(startOpen);
  const [text, setText] = useState("");
  const status = mine.data?.appeal?.status;

  if (status === "open") return <p className="appeal__note">{t("appeal.waiting")}</p>;
  if (!open)
    return (
      <button type="button" className="button button--small appeal__open" onClick={() => setOpen(true)}>
        {status === "rejected" ? t("appeal.again") : t("appeal.open")}
      </button>
    );
  return (
    <form
      className="appeal"
      onSubmit={(event) => {
        event.preventDefault();
        send.mutate({ text: text.trim(), decisionId });
      }}
    >
      <label className="field">
        <span className="field__label">{t("appeal.why")}</span>
        <textarea
          rows={3}
          minLength={10}
          maxLength={1000}
          value={text}
          onChange={(e) => setText(e.target.value)}
          dir="auto"
          required
        />
      </label>
      {send.isError && (
        <p className="notice">
          {send.error instanceof ApiRequestError && send.error.message === "appeal.wait"
            ? t("appeal.wait")
            : t("appeal.failed")}
        </p>
      )}
      <div className="row">
        <button
          type="submit"
          className="button button--signal button--small"
          disabled={text.trim().length < 10 || send.isPending}
        >
          {t("appeal.send")}
        </button>
        <button type="button" className="button button--quiet button--small" onClick={() => setOpen(false)}>
          {t("app.cancel")}
        </button>
      </div>
    </form>
  );
}
