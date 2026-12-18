import { useId, useState, type InputHTMLAttributes } from "react";
import { useI18n } from "../i18n";

interface FieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "id"> {
  label: string;
  hint?: string;
  error?: string;
}

/** A labelled input. Errors are announced and tied to the input; passwords get a Show button. */
export function Field({ label, hint, error, type = "text", dir = "auto", ...input }: FieldProps) {
  const { t } = useI18n();
  const id = useId();
  const [revealed, setRevealed] = useState(false);
  const isPassword = type === "password";
  const describedBy = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ") || undefined;

  return (
    <div className="field">
      <label className="field__label" htmlFor={id}>
        {label}
      </label>
      {/* The direction is set on the wrapper too, so the Show button stays at the end of the text. */}
      <div className="field__control" dir={dir === "auto" ? undefined : dir}>
        <input
          {...input}
          id={id}
          dir={dir}
          type={isPassword && revealed ? "text" : type}
          className="field__input"
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          style={isPassword ? { paddingInlineEnd: 84 } : undefined}
        />
        {isPassword && (
          <button
            type="button"
            className="field__toggle"
            onClick={() => setRevealed((value) => !value)}
            aria-label={revealed ? t("field.hidePassword") : t("field.showPassword")}
          >
            {revealed ? t("field.hide") : t("field.show")}
          </button>
        )}
      </div>
      {hint && !error && (
        <p className="field__hint" id={`${id}-hint`}>
          {hint}
        </p>
      )}
      {error && (
        <p className="field__error" id={`${id}-error`} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
