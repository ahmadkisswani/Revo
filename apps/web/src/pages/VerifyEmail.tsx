import { verifyEmailInput } from "@revo/contracts";
import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router";
import { useSendEmailCode, useSession, useSignOut, useVerifyEmail } from "../api/session";
import { CodeField } from "../components/CodeField";
import { useCountdown } from "../hooks/useCountdown";
import { AuthLayout } from "../layouts/AuthLayout";
import { useI18n } from "../i18n";
import { fieldErrors, requestErrors } from "./form-errors";

/** Right after sign-up: type the 6-digit code from the email, then the app opens. */
export function VerifyEmail() {
  const { t, error } = useI18n();
  const navigate = useNavigate();
  const { data: user } = useSession();
  const verify = useVerifyEmail();
  const resend = useSendEmailCode();
  const signOut = useSignOut();
  const { left, restart } = useCountdown(60);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [sentAgain, setSentAgain] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = verifyEmailInput.safeParse({ code: new FormData(event.currentTarget).get("code") });
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error.issues));
      return;
    }
    setErrors({});
    try {
      await verify.mutateAsync(parsed.data);
      navigate("/home", { replace: true });
    } catch (failure) {
      setErrors(requestErrors(failure));
    }
  }

  async function sendAgain() {
    setErrors({});
    setSentAgain(false);
    try {
      await resend.mutateAsync();
      setSentAgain(true);
    } catch (failure) {
      setErrors(requestErrors(failure));
    }
    restart();
  }

  return (
    <AuthLayout>
      <header className="topbar">
        <span className="wordmark">REVO</span>
      </header>
      <form className="page__body" onSubmit={onSubmit} noValidate>
        <h1>{t("verify.title")}</h1>
        <p>
          {t("verify.sentTo")} <bdi className="strong">{user?.email}</bdi>
        </p>
        {errors.form && (
          <p className="notice" role="alert">
            {error(errors.form)}
          </p>
        )}
        <CodeField label={t("verify.code")} error={errors.code && error(errors.code)} />
        <button className="button button--primary button--block" type="submit" disabled={verify.isPending}>
          {verify.isPending ? t("verify.submitting") : t("verify.submit")}
        </button>
        <p className="auth-link" role="status">
          {sentAgain ? t("verify.sentAgain") : t("verify.noEmail")}
        </p>
        <button
          className="button button--quiet button--block"
          type="button"
          onClick={sendAgain}
          disabled={left > 0 || resend.isPending}
        >
          {left > 0 ? t("verify.resendIn").replace("{seconds}", String(left)) : t("verify.resend")}
        </button>
        <p className="auth-link">
          {t("verify.wrongEmail")}{" "}
          <button
            type="button"
            className="link-button"
            onClick={() =>
              signOut.mutate(undefined, { onSettled: () => navigate("/sign-up", { replace: true }) })
            }
          >
            {t("verify.startOver")}
          </button>
        </p>
      </form>
    </AuthLayout>
  );
}
