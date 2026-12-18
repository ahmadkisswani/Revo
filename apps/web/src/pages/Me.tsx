import { updateProfileInput } from "@revo/contracts";
import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { useMyProfile, useSetAvatar, useUpdateProfile } from "../api/people";
import { useSession, useSignOut } from "../api/session";
import { Avatar } from "../components/Avatar";
import { Field } from "../components/Field";
import { prepareAvatar } from "../lib/image";
import { Icon } from "../components/Icon";
import { LanguageSwitch } from "../components/LanguageSwitch";
import { PasskeysPanel } from "../components/PasskeysPanel";
import { useI18n } from "../i18n";
import { fieldErrors, requestErrors } from "./form-errors";

export function Me() {
  const { t, error } = useI18n();
  const navigate = useNavigate();
  const { data: user } = useSession();
  const profile = useMyProfile();
  const avatar = useSetAvatar(user?.id);
  const update = useUpdateProfile();
  const signOut = useSignOut();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState(false);

  if (!user) return null;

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

  return (
    <>
      <header className="topbar">
        <h1 className="topbar__title">{t("me.title")}</h1>
      </header>
      <div className="page__body">
        <div className="avatar-edit">
          <Avatar id={user.id} name={profile.data?.displayName ?? user.displayName} size="large" />
          <div className="stack stack--tight">
            <h2 className="me__name" dir="auto">
              {profile.data?.displayName ?? user.displayName}
            </h2>
            <p className="me__handle" dir="ltr">
              @{user.username}
            </p>
            <span className="row">
              <label className="button button--small">
                {avatar.isPending
                  ? t("me.saving")
                  : t(profile.data?.avatarUrl ? "me.changePhoto" : "me.addPhoto")}
                <input
                  type="file"
                  accept="image/*"
                  className="visually-hidden"
                  disabled={avatar.isPending}
                  onChange={async (event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    if (file) avatar.mutate(await prepareAvatar(file));
                  }}
                />
              </label>
              {profile.data?.avatarUrl && (
                <button
                  type="button"
                  className="button button--quiet button--small"
                  disabled={avatar.isPending}
                  onClick={() => avatar.mutate(null)}
                >
                  {t("me.removePhoto")}
                </button>
              )}
            </span>
            {avatar.isError && (
              <p className="field__error" role="alert">
                {error(Object.values(requestErrors(avatar.error))[0] ?? "generic")}
              </p>
            )}
          </div>
        </div>

        <Link to={`/people/${user.id}`} className="me-link">
          <Icon name="me" size={24} />
          <span>{t("profile.view")}</span>
          <span aria-hidden="true">›</span>
        </Link>
        <Link to="/garage" className="me-link">
          <Icon name="garage" size={24} />
          <span>{t("garage.title")}</span>
          <span aria-hidden="true">›</span>
        </Link>

        <section aria-labelledby="profile-heading" className="panel">
          <h3 id="profile-heading" className="panel__title">
            {t("me.editProfile")}
          </h3>
          {profile.isPending && <p className="field__hint">{t("app.loading")}</p>}
          {profile.isError && <p className="notice">{t("me.settingUp")}</p>}
          {profile.data && (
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
          )}
        </section>

        <PasskeysPanel />

        <section aria-labelledby="language-heading" className="panel">
          <h3 id="language-heading" className="panel__title">
            {t("me.language")}
          </h3>
          <LanguageSwitch />
        </section>

        <p className="field__hint">
          {t("me.signedInAs")} <bdi>{user.email}</bdi>
        </p>
        <button
          className="button button--block"
          type="button"
          disabled={signOut.isPending}
          onClick={() => signOut.mutate(undefined, { onSettled: () => navigate("/", { replace: true }) })}
        >
          {t("me.signOut")}
        </button>
      </div>
    </>
  );
}
