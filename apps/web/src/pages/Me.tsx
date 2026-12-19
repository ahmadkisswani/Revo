import { updateProfileInput } from "@revo/contracts";
import { useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import { useMyProfile, useSetAvatar, useUpdateProfile } from "../api/people";
import { usePasskeys } from "../api/easy-sign-in";
import { useSession, useSignOut } from "../api/session";
import { Avatar } from "../components/Avatar";
import { Field } from "../components/Field";
import { Icon, type IconName } from "../components/Icon";
import { LanguageSwitch } from "../components/LanguageSwitch";
import { PasskeysPanel } from "../components/PasskeysPanel";
import { prepareAvatar } from "../lib/image";
import { useI18n } from "../i18n";
import { fieldErrors, requestErrors } from "./form-errors";

type Part = "profile" | "security" | "language";

/**
 * Me: who you are at the top, shortcuts as tiles, and settings as cards that open one at a time,
 * so the page stays short and every part is one tap away.
 */
export function Me() {
  const { t, error, language } = useI18n();
  const navigate = useNavigate();
  const { data: user } = useSession();
  const profile = useMyProfile();
  const avatar = useSetAvatar(user?.id);
  const signOut = useSignOut();
  const passkeys = usePasskeys();
  const [open, setOpen] = useState<Part | null>(null);

  if (!user) return null;
  const name = profile.data?.displayName ?? user.displayName;
  const toggle = (part: Part) => setOpen((current) => (current === part ? null : part));
  const passkeyCount = passkeys.data?.length ?? 0;

  return (
    <>
      <header className="topbar">
        <h1 className="topbar__title">{t("me.title")}</h1>
      </header>
      <div className="page__body me">
        <section className="me-card avatar-edit">
          <label
            className="me-card__photo"
            aria-label={t(profile.data?.avatarUrl ? "me.changePhoto" : "me.addPhoto")}
          >
            <Avatar id={user.id} name={name} size="large" />
            <span className="me-card__camera" aria-hidden="true">
              <Icon name="plus" size={16} />
            </span>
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
          <div className="me-card__who">
            <h2 className="me__name" dir="auto">
              {name}
            </h2>
            <p className="me__handle" dir="ltr">
              @{user.username}
            </p>
            {profile.data && (
              <p className="me-card__counts">
                <strong>{profile.data.followersCount}</strong> {t("profile.followers")} ·{" "}
                <strong>{profile.data.followingCount}</strong> {t("profile.following")}
              </p>
            )}
            {avatar.isPending && <p className="field__hint">{t("me.saving")}</p>}
            {profile.data?.avatarUrl && !avatar.isPending && (
              <button
                type="button"
                className="link-button me-card__remove"
                onClick={() => avatar.mutate(null)}
              >
                {t("me.removePhoto")}
              </button>
            )}
            {avatar.isError && (
              <p className="field__error" role="alert">
                {error(Object.values(requestErrors(avatar.error))[0] ?? "generic")}
              </p>
            )}
          </div>
        </section>

        <nav className="me-tiles" aria-label={t("me.title")}>
          <Tile to={`/people/${user.id}`} icon="me" label={t("profile.view")} />
          <Tile to="/garage" icon="garage" label={t("garage.title")} />
          <Tile to="/market" icon="market" label={t("tabs.market")} />
          <Tile to="/search" icon="search" label={t("search.open")} />
        </nav>

        <div className="me-cards">
          <Card
            part="profile"
            open={open === "profile"}
            onToggle={toggle}
            icon="me"
            title={t("me.editProfile")}
            summary={profile.data?.bio || t("me.profileSummary")}
          >
            <ProfileForm />
          </Card>
          <Card
            part="security"
            open={open === "security"}
            onToggle={toggle}
            icon="key"
            title={t("me.security")}
            summary={t("me.securitySummary").replace("{n}", String(passkeyCount))}
          >
            <PasskeysPanel bare />
          </Card>
          <Card
            part="language"
            open={open === "language"}
            onToggle={toggle}
            icon="chat"
            title={t("me.language")}
            summary={language === "ar" ? "العربية" : "English"}
          >
            <LanguageSwitch />
          </Card>
        </div>

        <section className="me-account">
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
        </section>
      </div>
    </>
  );
}

function Tile({ to, icon, label }: { to: string; icon: IconName; label: string }) {
  return (
    <Link to={to} className="me-tile">
      <Icon name={icon} size={26} />
      <span>{label}</span>
    </Link>
  );
}

/** A settings card: the title and its current state; tap to open it, tap again to close. */
function Card({
  part,
  open,
  onToggle,
  icon,
  title,
  summary,
  children,
}: {
  part: Part;
  open: boolean;
  onToggle: (part: Part) => void;
  icon: IconName;
  title: string;
  summary: string;
  children: ReactNode;
}) {
  const id = `me-${part}`;
  return (
    <section className={`me-section${open ? " me-section--open" : ""}`}>
      <button
        type="button"
        className="me-section__head"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => onToggle(part)}
      >
        <Icon name={icon} size={22} />
        <span className="me-section__text">
          <strong>{title}</strong>
          <span className="me-section__summary" dir="auto">
            {summary}
          </span>
        </span>
        <span className="me-section__chevron" aria-hidden="true">
          ›
        </span>
      </button>
      {open && (
        <div id={id} className="me-section__body">
          {children}
        </div>
      )}
    </section>
  );
}

function ProfileForm() {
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
