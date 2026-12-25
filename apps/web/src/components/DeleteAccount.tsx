import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { api, ApiRequestError } from "../api/client";
import { forgetCache } from "../api/persist";
import { useSession } from "../api/session";
import { useI18n } from "../i18n";
import { CodeField } from "./CodeField";

/**
 * Delete my account (ADR 0043): what happens, a code sent by email, then the final button.
 * After it: signed out everywhere, hidden for 30 days, then deleted; signing in cancels.
 */
export function DeleteAccount() {
  const { t, language } = useI18n();
  const { data: user } = useSession();
  const queryClient = useQueryClient();
  const [sent, setSent] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [until, setUntil] = useState<string | null>(null);
  const send = useMutation({ mutationFn: () => api<{ sent: boolean }>("POST", "/auth/delete/code") });
  const confirm = useMutation({
    mutationFn: (code: string) => api<{ deleteAfter: string }>("POST", "/auth/delete", { code }),
    // Signed out everywhere: nothing of the account stays saved on this phone (ADR 0069).
    onSuccess: () => forgetCache(queryClient),
  });

  const ask = () => {
    setProblem(null);
    send.mutate(undefined, {
      onSuccess: () => setSent(true),
      onError: (error) =>
        setProblem(
          error instanceof ApiRequestError && error.status === 429 ? "deleteAccount.wait" : "error.generic",
        ),
    });
  };
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setProblem(null);
    const code = String(new FormData(event.currentTarget).get("code") ?? "").trim();
    confirm.mutate(code, {
      onSuccess: ({ deleteAfter }) => setUntil(deleteAfter),
      onError: (error) =>
        setProblem(
          error instanceof ApiRequestError && error.problem.fields?.code
            ? `error.${error.problem.fields.code}`
            : "error.generic",
        ),
    });
  };

  if (until) {
    const day = new Date(until).toLocaleDateString(language, { dateStyle: "long" });
    return (
      <div className="stack delete-account">
        <h2>{t("deleteAccount.doneTitle")}</h2>
        <p>{t("deleteAccount.doneText").replace("{date}", day)}</p>
        <button
          type="button"
          className="button button--signal button--block"
          onClick={() => (queryClient.clear(), location.assign("/"))}
        >
          {t("deleteAccount.ok")}
        </button>
      </div>
    );
  }

  return (
    <div className="stack delete-account">
      <p>{t("deleteAccount.intro")}</p>
      <ul className="delete-account__list">
        <li>{t("deleteAccount.point1")}</li>
        <li>{t("deleteAccount.point2")}</li>
        <li>{t("deleteAccount.point3")}</li>
        <li>{t("deleteAccount.point4")}</li>
      </ul>
      <p className="field__hint">{t("deleteAccount.downloadFirst")}</p>
      {!sent ? (
        <button
          type="button"
          className="button button--danger button--block"
          disabled={send.isPending}
          onClick={ask}
        >
          {t("deleteAccount.sendCode")}
        </button>
      ) : (
        <form className="stack" onSubmit={onSubmit} noValidate>
          <p className="field__hint">
            {t("deleteAccount.codeSent")} <bdi>{user?.email}</bdi>
          </p>
          <CodeField label={t("deleteAccount.codeLabel")} />
          <button type="submit" className="button button--danger button--block" disabled={confirm.isPending}>
            {t("deleteAccount.confirm")}
          </button>
          <button
            type="button"
            className="button button--quiet button--block"
            onClick={ask}
            disabled={send.isPending}
          >
            {t("deleteAccount.resend")}
          </button>
        </form>
      )}
      {problem && (
        <p className="field__error" role="alert">
          {t(problem as never)}
        </p>
      )}
    </div>
  );
}
