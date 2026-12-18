import { signInInput } from "@revo/contracts";
import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { ApiRequestError } from "../api/client";
import { useSignIn } from "../api/session";
import { Field } from "../components/Field";
import { fieldErrors } from "./form-errors";

export function SignIn() {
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
    } catch (error) {
      if (error instanceof ApiRequestError) setErrors({ ...error.fields, form: error.message });
    }
  }

  return (
    <div className="app-frame">
      <header className="topbar">
        <Link to="/" className="wordmark" aria-label="Revo home">
          REVO
        </Link>
      </header>
      <form className="page__body" onSubmit={onSubmit} noValidate>
        <h1>Welcome back</h1>
        {errors.form && (
          <p className="notice" role="alert">
            {errors.form}
          </p>
        )}
        <Field
          label="Email"
          name="email"
          type="email"
          autoComplete="email"
          inputMode="email"
          error={errors.email}
        />
        <Field
          label="Password"
          name="password"
          type="password"
          autoComplete="current-password"
          error={errors.password}
        />
        <button className="button button--primary button--block" type="submit" disabled={signIn.isPending}>
          {signIn.isPending ? "Signing in…" : "Sign in"}
        </button>
        <p>
          New here? <Link to="/sign-up">Create an account</Link>
        </p>
      </form>
    </div>
  );
}
