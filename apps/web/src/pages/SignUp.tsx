import { signUpInput } from "@revo/contracts";
import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { ApiRequestError } from "../api/client";
import { useSignUp } from "../api/session";
import { Field } from "../components/Field";
import { fieldErrors } from "./form-errors";

/** One screen: name, email, password. Nothing else is asked before people get in. */
export function SignUp() {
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
    });
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error.issues));
      return;
    }
    setErrors({});
    try {
      await signUp.mutateAsync(parsed.data);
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
        <h1>Join Revo</h1>
        {errors.form && !Object.keys(errors).some((key) => key !== "form") && (
          <p className="notice" role="alert">
            {errors.form}
          </p>
        )}
        <Field label="Your name" name="displayName" autoComplete="name" error={errors.displayName} />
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
          autoComplete="new-password"
          hint="At least 8 characters."
          error={errors.password}
        />
        <button className="button button--primary button--block" type="submit" disabled={signUp.isPending}>
          {signUp.isPending ? "Creating your account…" : "Create account"}
        </button>
        <p>
          Already on Revo? <Link to="/sign-in">Sign in</Link>
        </p>
      </form>
    </div>
  );
}
