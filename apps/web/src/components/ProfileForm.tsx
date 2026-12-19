import { updateProfileInput } from "@revo/contracts";
import { useState, type FormEvent } from "react";
import { useMyProfile, useUpdateProfile } from "../api/people";
import { useI18n } from "../i18n";
import { fieldErrors, requestErrors } from "../pages/form-errors";
import { Field } from "./Field";

/** Name and bio. */
export function ProfileForm() {
  const { t, error } = useI18n();
  const profile = useMyProfile();
  const update = useUpdateProfile();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState(false);

  async function onSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaved(false);
    const form = new FormData(event.currentTarget);
    const parsed = updateProfileInput.safeParse({
      displayName: form.get("displayName"),
      bio: form.get("bio"),
    });
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error.issues));
      return;
    }
    setErrors({});
    try {
      await update.mutateAsync(parsed.data);
      setSaved(true);
    } catch (failure) {
      setErrors(requestErrors(failure));
    }
  }

  if (profile.isPending) return <p className="field__hint">{t("app.loading")}</p>;
  if (profile.isError || !profile.data) return <p className="notice">{t("me.settingUp")}</p>;
  return (
    <form className="stack" onSubmit={onSave} noValidate>
      {errors.form && (
        <p className="notice" role="alert">
          {error(errors.form)}
        </p>
      )}
      <Field
        label={t("me.name")}
        name="displayName"
        defaultValue={profile.data.displayName}
        autoComplete="name"
        error={errors.displayName && error(errors.displayName)}
      />
      <div className="field">
        <label className="field__label" htmlFor="bio">
          {t("me.bio")}
        </label>
        <textarea
          id="bio"
          name="bio"
          className="field__input field__input--area"
          dir="auto"
          rows={3}
          maxLength={280}
          defaultValue={profile.data.bio ?? ""}
          aria-invalid={errors.bio ? true : undefined}
          aria-describedby="bio-hint"
        />
        <p className="field__hint" id="bio-hint">
          {errors.bio ? error(errors.bio) : t("me.bioHint")}
        </p>
      </div>
      <div className="row">
        <button className="button button--primary" type="submit" disabled={update.isPending}>
          {update.isPending ? t("me.saving") : t("me.save")}
        </button>
        {saved && (
          <span role="status" className="saved">
            {t("me.saved")}
          </span>
        )}
      </div>
    </form>
  );
}
