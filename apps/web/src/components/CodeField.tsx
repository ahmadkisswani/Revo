import { EMAIL_CODE_LENGTH } from "@revo/contracts";
import { Field } from "./Field";

/** The 6-digit email code. Phones offer the code from the email or SMS bar. */
export function CodeField({ label, error }: { label: string; error?: string }) {
  return (
    <Field
      label={label}
      name="code"
      inputMode="numeric"
      autoComplete="one-time-code"
      pattern="[0-9]*"
      maxLength={EMAIL_CODE_LENGTH}
      dir="ltr"
      error={error}
    />
  );
}
