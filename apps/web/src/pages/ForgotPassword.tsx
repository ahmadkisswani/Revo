import { forgotPasswordInput, resetPasswordInput } from "@revo/contracts";
import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { useForgotPassword, useResetPassword } from "../api/session";
import { CodeField } from "../components/CodeField";
import { Field } from "../components/Field";
import { useCountdown } from "../hooks/useCountdown";
import { AuthLayout } from "../layouts/AuthLayout";
import { useI18n } from "../i18n";
import { fieldErrors, requestErrors } from "./form-errors";

/** Two steps: the email, then the emailed code with a new password. */
export function ForgotPassword() {
  const { t, error } = useI18n();
  const [email, setEmail] = useState<string | null>(null);

  return (
    <AuthLayout>
      <header className="topbar">
        <Link to="/" className="wordmark" aria-label={t("welcome.home")}>
          REVO
        </Link>
      </header>
      {email === null ? (
        <AskForCode onSent={setEmail} t={t} error={error} />
      ) : (
        <ChooseNewPassword email={email} onChangeEmail={() => setEmail(null)} t={t} error={error} />
      )}
    </AuthLayout>
  );
}

type Text = Pick<ReturnType<typeof useI18n>, "t" | "error">;

function AskForCode({ onSent, t, error }: Text & { onSent: (email: string) => void }) {
  const forgot = useForgotPassword();
  const [errors, setErrors] = useState<Record<string, string>>({});

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = forgotPasswordInput.safeParse({ email: new FormData(event.currentTarget).get("email") });
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error.issues));
      return;
    }
    setErrors({});
    try {
      await forgot.mutateAsync(parsed.data);
      onSent(parsed.data.email);
    } catch (failure) {
      setErrors(requestErrors(failure));
    }
  }

  return (
    <form className="page__body" onSubmit={onSubmit} noValidate>
      <h1>{t("forgot.title")}</h1>
      <p>{t("forgot.text")}</p>
      {errors.form && (
        <p className="notice" role="alert">
          {error(errors.form)}
        </p>
      )}
      <Field
        label={t("field.email")}
        name="email"
        type="email"
        autoComplete="email"
        inputMode="email"
        dir="ltr"
        error={errors.email && error(errors.email)}
      />
      <button className="button button--primary button--block" type="submit" disabled={forgot.isPending}>
        {forgot.isPending ? t("forgot.sending") : t("forgot.send")}
      </button>
      <p className="auth-link">
        <Link to="/sign-in">{t("forgot.back")}</Link>
      </p>
    </form>
  );
}

function ChooseNewPassword({
  email,
  onChangeEmail,
  t,
  error,
}: Text & { email: string; onChangeEmail: () => void }) {
  const navigate = useNavigate();
  const reset = useResetPassword();
  const forgot = useForgotPassword();
  const { left, restart } = useCountdown(60);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [sentAgain, setSentAgain] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const parsed = resetPasswordInput.safeParse({
      email,
      code: form.get("code"),
      password: form.get("password"),
    });
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error.issues));
      return;
    }
    setErrors({});
    try {
      await reset.mutateAsync(parsed.data);
      navigate("/home", { replace: true });
    } catch (failure) {
      setErrors(requestErrors(failure));
    }
  }

  async function sendAgain() {
    setSentAgain(false);
    try {
      await forgot.mutateAsync({ email });
      setSentAgain(true);
    } catch (failure) {
      setErrors(requestErrors(failure));
    }
    restart();
  }

  return (
    <form className="page__body" onSubmit={onSubmit} noValidate>
      <h1>{t("forgot.codeTitle")}</h1>
      <p>
        {t("forgot.sentTo")} <bdi className="strong">{email}</bdi>
      </p>
      {errors.form && (
        <p className="notice" role="alert">
          {error(errors.form)}
        </p>
      )}
      <CodeField label={t("verify.code")} error={errors.code && error(errors.code)} />
      <Field
        label={t("forgot.newPassword")}
        name="password"
        type="password"
        autoComplete="new-password"
        dir="ltr"
        hint={t("signUp.passwordHint")}
        error={errors.password && error(errors.password)}
      />
      <button className="button button--primary button--block" type="submit" disabled={reset.isPending}>
        {reset.isPending ? t("forgot.saving") : t("forgot.save")}
      </button>
      <p className="auth-link" role="status">
        {sentAgain ? t("verify.sentAgain") : t("verify.noEmail")}
      </p>
      <button
        className="button button--quiet button--block"
        type="button"
        onClick={sendAgain}
        disabled={left > 0 || forgot.isPending}
      >
        {left > 0 ? t("verify.resendIn").replace("{seconds}", String(left)) : t("verify.resend")}
      </button>
      <p className="auth-link">
        <button type="button" className="link-button" onClick={onChangeEmail}>
          {t("forgot.otherEmail")}
        </button>
      </p>
    </form>
  );
}
