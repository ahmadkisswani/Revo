import { GooglePhotoOffer } from "../components/GooglePhotoOffer";
import { AboutYou } from "../components/AboutYou";
import { NotificationsPanel } from "../components/NotificationsPanel";
import { useState, type ReactNode } from "react";
import { Link, NavLink, useNavigate, useParams } from "react-router";
import { useMyProfile, useSetAvatar } from "../api/people";
import { usePasskeys } from "../api/easy-sign-in";
import { useSession, useSignOut } from "../api/session";
import { Avatar } from "../components/Avatar";
import { Icon, type IconName } from "../components/Icon";
import { Interests } from "../components/Interests";
import { PasskeysPanel } from "../components/PasskeysPanel";
import { ProfileForm } from "../components/ProfileForm";
import { prepareAvatar } from "../lib/image";
import { LANGUAGES, useI18n } from "../i18n";
import type { MessageKey } from "../i18n/en";

type Part = "profile" | "about" | "security" | "notifications" | "language" | "interests";
const PARTS: { id: Part; icon: IconName; label: MessageKey }[] = [
  { id: "profile", icon: "me", label: "me.editProfile" },
  { id: "about", icon: "people", label: "details.title" },
  { id: "security", icon: "key", label: "me.security" },
  { id: "notifications", icon: "alerts", label: "push.title" },
  { id: "language", icon: "globe", label: "me.language" },
  { id: "interests", icon: "heart", label: "interests.title" },
];

/**
 * Settings: a list of rows (icon, name, current value, ›).
 * Phones: the list, then one part per screen. Computers: the list on the left, the chosen part
 * on the right.
 */
export function Settings() {
  const { t } = useI18n();
  const { part } = useParams();
  const current = PARTS.find((item) => item.id === part)?.id ?? null;

  return (
    <>
      <header className="topbar">
        <Link to={current ? "/settings" : "/me"} className="topbar__back settings__back">
          {t("app.back")}
        </Link>
        <h1 className="topbar__title">
          {current ? t(PARTS.find((x) => x.id === current)!.label) : t("settings.title")}
        </h1>
        <span aria-hidden="true" />
      </header>
      <div className={`page__body settings${current ? " settings--detail" : ""}`}>
        <SettingsList current={current} />
        <section className="settings__detail">
          {current === "profile" && <EditProfile />}
          {current === "about" && <AboutYou />}
          {current === "security" && <PasskeysPanel bare />}
          {current === "notifications" && <NotificationsPanel />}
          {current === "language" && <LanguagePicker />}
          {current === "interests" && <Interests />}
          {!current && <p className="field__hint settings__pick">{t("settings.pick")}</p>}
        </section>
      </div>
    </>
  );
}

function SettingsList({ current }: { current: Part | null }) {
  const { t, language } = useI18n();
  const navigate = useNavigate();
  const { data: user } = useSession();
  const passkeys = usePasskeys();
  const signOut = useSignOut();
  const [confirm, setConfirm] = useState(false);
  const values: Record<Part, string> = {
    profile: "",
    about: "",
    security: t("me.passkeyCount").replace("{n}", String(passkeys.data?.length ?? 0)),
    notifications: "",
    language: LANGUAGES.find((option) => option.code === language)?.label ?? "",
    interests: "",
  };

  return (
    <nav className="settings__list" aria-label={t("settings.title")}>
      <h2 className="settings__group">{t("settings.account")}</h2>
      <ul className="rows">
        {PARTS.map((item) => (
          <li key={item.id}>
            <NavLink
              to={`/settings/${item.id}`}
              className="row-link"
              aria-current={current === item.id ? "page" : undefined}
            >
              <Icon name={item.icon} size={22} />
              <span className="row-link__label">{t(item.label)}</span>
              {values[item.id] && <span className="row-link__value">{values[item.id]}</span>}
              <span className="row-link__chevron" aria-hidden="true">
                ›
              </span>
            </NavLink>
          </li>
        ))}
      </ul>

      <h2 className="settings__group">{t("settings.more")}</h2>
      <ul className="rows">
        <li>
          <Link to="/garage" className="row-link">
            <Icon name="garage" size={22} />
            <span className="row-link__label">{t("garage.title")}</span>
            <span className="row-link__chevron" aria-hidden="true">
              ›
            </span>
          </Link>
        </li>
        <li>
          <button type="button" className="row-link row-link--danger" onClick={() => setConfirm(true)}>
            <Icon name="logout" size={22} />
            <span className="row-link__label">{t("me.signOut")}</span>
          </button>
        </li>
      </ul>
      <p className="field__hint settings__email">
        {t("me.signedInAs")} <bdi>{user?.email}</bdi>
      </p>

      {confirm && (
        <Sheet title={t("me.signOut")} onClose={() => setConfirm(false)}>
          <p>{t("settings.signOutAsk")}</p>
          <button
            type="button"
            className="button button--signal button--block"
            disabled={signOut.isPending}
            onClick={() => signOut.mutate(undefined, { onSettled: () => navigate("/", { replace: true }) })}
          >
            {t("settings.signOutYes")}
          </button>
          <button type="button" className="button button--block" onClick={() => setConfirm(false)}>
            {t("app.cancel")}
          </button>
        </Sheet>
      )}
    </nav>
  );
}

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
      <button type="button" className="sheet__backdrop" aria-hidden="true" tabIndex={-1} onClick={onClose} />
      <div className="sheet__panel">
        <h2 id="sheet-title" className="sheet__title">
          {title}
        </h2>
        {children}
      </div>
    </div>
  );
}

function EditProfile() {
  const { t } = useI18n();
  const { data: user } = useSession();
  const profile = useMyProfile();
  const avatar = useSetAvatar(user?.id);
  if (!user) return null;
  return (
    <div className="stack">
      <GooglePhotoOffer />
      <div className="settings__photo avatar-edit">
        <label
          className="me-profile__photo"
          aria-label={t(profile.data?.avatarUrl ? "me.changePhoto" : "me.addPhoto")}
        >
          <Avatar id={user.id} name={profile.data?.displayName ?? user.displayName} size="large" />
          <span className="me-profile__badge" aria-hidden="true">
            <Icon name="edit" size={16} />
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
        {profile.data?.avatarUrl && (
          <button
            type="button"
            className="link-button"
            disabled={avatar.isPending}
            onClick={() => avatar.mutate(null)}
          >
            {t("me.removePhoto")}
          </button>
        )}
      </div>
      <ProfileForm />
    </div>
  );
}

/** Each language written in itself, with a round check like a radio list. */
function LanguagePicker() {
  const { language, setLanguage, t } = useI18n();
  return (
    <ul className="rows" role="radiogroup" aria-label={t("me.language")}>
      {LANGUAGES.map((option) => (
        <li key={option.code}>
          <button
            type="button"
            role="radio"
            aria-checked={language === option.code}
            lang={option.code}
            className="row-link"
            onClick={() => setLanguage(option.code)}
          >
            <span className="row-link__label">{option.label}</span>
            <span className="radio-dot" aria-hidden="true" />
          </button>
        </li>
      ))}
    </ul>
  );
}
