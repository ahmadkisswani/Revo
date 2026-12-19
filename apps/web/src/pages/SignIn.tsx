import { signInInput } from "@revo/contracts";
import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { useSignIn } from "../api/session";
import { EasySignIn } from "../components/EasySignIn";
import { Field } from "../components/Field";
import { AuthLayout } from "../layouts/AuthLayout";
import { useI18n } from "../i18n";
import { fieldErrors, requestErrors } from "./form-errors";

export function SignIn() {
  const { t, error } = useI18n();
  const navigate = useNavigate();
  const signIn = useSignIn();
  const [errors, setErrors] = useState<Record<string, string>>({});

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const parsed = signInInput.safeParse({ email: form.get("email"), password: form.get("password") });
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error.issues));
      return;
    }
    setErrors({});
    try {
      await signIn.mutateAsync(parsed.data);
      navigate("/home", { replace: true });
    } catch (failure) {
      setErrors(requestErrors(failure, "wrongLogin"));
    }
  }

  const formMessage = errors.form === "wrongLogin" ? t("signIn.wrong") : errors.form && error(errors.form);

  return (
    <AuthLayout>
      <header className="topbar">
        <Link to="/" className="wordmark" aria-label={t("welcome.home")}>
          REVO
        </Link>
      </header>
      <form className="page__body" onSubmit={onSubmit} noValidate>
        <h1>{t("signIn.title")}</h1>
        <EasySignIn passkey />
        {formMessage && (
          <p className="notice" role="alert">
            {formMessage}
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
        <Field
          label={t("field.password")}
          name="password"
          type="password"
          autoComplete="current-password"
          dir="ltr"
          error={errors.password && error(errors.password)}
        />
        <p className="auth-link">
          <Link to="/forgot-password">{t("signIn.forgot")}</Link>
        </p>
        <button className="button button--primary button--block" type="submit" disabled={signIn.isPending}>
          {signIn.isPending ? t("signIn.submitting") : t("signIn.submit")}
        </button>
        <p>
          {t("signIn.new")} <Link to="/sign-up">{t("signIn.createLink")}</Link>
        </p>
      </form>
    </AuthLayout>
  );
}
