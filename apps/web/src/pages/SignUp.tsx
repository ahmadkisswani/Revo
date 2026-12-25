import { signUpInput } from "@revo/contracts";
import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { useSignUp } from "../api/session";
import { EasySignIn } from "../components/EasySignIn";
import { Field } from "../components/Field";
import { AuthLayout } from "../layouts/AuthLayout";
import { useI18n } from "../i18n";
import { fieldErrors, requestErrors } from "./form-errors";
import "../styles/public.css";

/** One screen: name, email, password. Nothing else is asked before people get in. */
export function SignUp() {
  const { t, error } = useI18n();
  const navigate = useNavigate();
  const signUp = useSignUp();
  const [errors, setErrors] = useState<Record<string, string>>({});

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const parsed = signUpInput.safeParse({
      displayName: form.get("displayName"),
      email: form.get("email"),
      password: form.get("password"),
      // Shown ticked with plain words; unticking keeps shared links for members only (ADR 0073).
      publicLinks: form.get("publicLinks") === "on",
    });
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error.issues));
      return;
    }
    setErrors({});
    try {
      await signUp.mutateAsync(parsed.data);
      navigate("/home", { replace: true });
    } catch (failure) {
      setErrors(requestErrors(failure));
    }
  }

  return (
    <AuthLayout>
      <header className="topbar">
        <Link to="/" className="wordmark" aria-label={t("welcome.home")}>
          REVO
        </Link>
      </header>
      <form className="page__body" onSubmit={onSubmit} noValidate>
        <h1>{t("signUp.title")}</h1>
        <EasySignIn />
        {errors.form && (
          <p className="notice" role="alert">
            {error(errors.form)}
          </p>
        )}
        <Field
          label={t("signUp.name")}
          name="displayName"
          autoComplete="name"
          error={errors.displayName && error(errors.displayName)}
        />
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
          autoComplete="new-password"
          dir="ltr"
          hint={t("signUp.passwordHint")}
          error={errors.password && error(errors.password)}
        />
        <label className="public-consent">
          <input type="checkbox" name="publicLinks" defaultChecked />
          <span>{t("links.signUp")}</span>
        </label>
        <button className="button button--primary button--block" type="submit" disabled={signUp.isPending}>
          {signUp.isPending ? t("signUp.submitting") : t("signUp.submit")}
        </button>
        <p>
          {t("signUp.haveAccount")} <Link to="/sign-in">{t("signUp.signInLink")}</Link>
        </p>
      </form>
    </AuthLayout>
  );
}
