import { DeleteAccount } from "../components/DeleteAccount";
import { DevicesPanel } from "../components/DevicesPanel";
import { GooglePhotoOffer } from "../components/GooglePhotoOffer";
import { AboutYou } from "../components/AboutYou";
import { NotificationsPanel } from "../components/NotificationsPanel";
import { useState, type ReactNode, useEffect, useRef } from "react";
import { Link, NavLink, useNavigate, useParams } from "react-router";
import { useBlocked, useDetails, useMyProfile, useSetAvatar } from "../api/people";
import { BlockedPeople } from "../components/BlockedPeople";
import { MyStanding } from "../components/MyStanding";
import { PublicLinksPanel } from "../components/PublicLinks";
import { usePublicLinks } from "../api/public";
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
import { THEMES, useThemeChoice } from "../lib/theme";

type Part =
  | "profile"
  | "about"
  | "security"
  | "devices"
  | "notifications"
  | "language"
  | "appearance"
  | "interests"
  | "blocked"
  | "standing"
  | "links"
  | "data"
  | "delete";
type Group = "account" | "use" | "visibility" | "data" | "about";
/** Grouped like other big apps: your account, how you use Revo, who can see your content. */
const PARTS: { id: Part; icon: IconName; label: MessageKey; group: Group }[] = [
  { id: "profile", icon: "me", label: "me.editProfile", group: "account" },
  { id: "about", icon: "people", label: "details.title", group: "account" },
  { id: "security", icon: "key", label: "me.security", group: "account" },
  { id: "devices", icon: "phone", label: "devices.title", group: "account" },
  { id: "notifications", icon: "alerts", label: "push.title", group: "use" },
  { id: "language", icon: "globe", label: "me.language", group: "use" },
  { id: "appearance", icon: "contrast", label: "theme.title", group: "use" },
  { id: "interests", icon: "heart", label: "interests.title", group: "use" },
  { id: "blocked", icon: "block", label: "blocked.title", group: "visibility" },
  { id: "standing", icon: "shield", label: "standing.title", group: "visibility" },
  { id: "links", icon: "globe", label: "links.title", group: "visibility" },
  { id: "data", icon: "download", label: "data.title", group: "data" },
  { id: "delete", icon: "trash", label: "deleteAccount.title", group: "data" },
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
  const detail = useRef<HTMLElement>(null);
  // Picking a part far down the list: bring the part into view and move focus there,
  // so it's clear something opened (on computers it shows beside the list).
  useEffect(() => {
    const el = detail.current;
    if (!current || !el) return;
    const top = el.getBoundingClientRect().top;
    if (top < 0 || top > window.innerHeight * 0.6) {
      const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      el.scrollIntoView({ block: "start", behavior: reduce ? "auto" : "smooth" });
    }
    el.focus({ preventScroll: true });
  }, [current]);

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
        <section className="settings__detail" ref={detail} tabIndex={-1}>
          {current === "profile" && <EditProfile />}
          {current === "about" && <AboutYou />}
          {current === "security" && <PasskeysPanel bare />}
          {current === "devices" && <DevicesPanel />}
          {current === "notifications" && <NotificationsPanel />}
          {current === "language" && <LanguagePicker />}
          {current === "appearance" && <ThemePicker />}
          {current === "interests" && <Interests />}
          {current === "blocked" && <BlockedPeople />}
          {current === "standing" && <MyStanding />}
          {current === "links" && <PublicLinksPanel />}
          {current === "data" && <DownloadData />}
          {current === "delete" && <DeleteAccount />}
          {!current && <p className="field__hint settings__pick">{t("settings.pick")}</p>}
        </section>
      </div>
    </>
  );
}

const GROUPS: { id: Group; label: MessageKey }[] = [
  { id: "account", label: "settings.groupAccount" },
  { id: "use", label: "settings.groupUse" },
  { id: "visibility", label: "settings.groupVisibility" },
  { id: "data", label: "settings.groupData" },
  { id: "about", label: "settings.groupAbout" },
];

function SettingsList({ current }: { current: Part | null }) {
  const { t, language } = useI18n();
  const navigate = useNavigate();
  const { data: user } = useSession();
  const passkeys = usePasskeys();
  const details = useDetails();
  const blocked = useBlocked();
  const links = usePublicLinks();
  const signOut = useSignOut();
  const [confirm, setConfirm] = useState(false);
  const [query, setQuery] = useState("");
  const city = details.data?.details.city;
  const [theme] = useThemeChoice();
  const values: Record<Part, string> = {
    profile: "",
    about: city || (details.data ? t("details.notSay") : ""),
    security: t("me.passkeyCount").replace("{n}", String(passkeys.data?.length ?? 0)),
    devices: "",
    notifications: "",
    language: LANGUAGES.find((option) => option.code === language)?.label ?? "",
    appearance: t(`theme.${theme}`),
    interests: "",
    blocked: blocked.data ? String(blocked.data.length) : "",
    standing: "",
    links: links.data ? t(links.data.allowed ? "links.on" : "links.off") : "",
    data: "",
    delete: "",
  };
  // Search: by the row's name, in the current language.
  const q = query.trim().toLocaleLowerCase(language);
  const matches = (label: string) => !q || label.toLocaleLowerCase(language).includes(q);
  const garageLabel = t("garage.title");
  const savedLabel = t("saved.title");
  const signOutLabel = t("me.signOut");
  // Help, Privacy and Terms: public pages, open signed out too.
  const aboutLinks = [
    { to: "/help", icon: "comment", label: t("legal.help") },
    { to: "/privacy", icon: "shield", label: t("legal.privacy") },
    { to: "/terms", icon: "edit", label: t("legal.terms") },
  ] as const;

  const row = (item: (typeof PARTS)[number]) => (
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
  );

  return (
    <nav className="settings__list" aria-label={t("settings.title")}>
      <label className="search-bar__field settings__search">
        <Icon name="search" size={18} />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("settings.search")}
          aria-label={t("settings.search")}
        />
      </label>

      {/* Super admin: the dashboard, first in the list, only for admins. */}
      {user?.isAdmin && matches(t("settings.adminDashboard")) && (
        <section>
          <h2 className="settings__group">
            {t(user.adminRole === "super" ? "settings.groupAdmin" : "settings.groupAdminLimited")}
          </h2>
          <ul className="rows">
            <li>
              <Link to="/admin" className="row-link">
                <Icon name="settings" size={22} />
                <span className="row-link__label">{t("settings.adminDashboard")}</span>
                <span className="row-link__chevron" aria-hidden="true">
                  ›
                </span>
              </Link>
            </li>
            {user.adminRole === "super" && (
              <li>
                <Link to="/admin/admins" className="row-link">
                  <Icon name="shield" size={22} />
                  <span className="row-link__label">{t("admins.title")}</span>
                  <span className="row-link__chevron" aria-hidden="true">
                    ›
                  </span>
                </Link>
              </li>
            )}
          </ul>
        </section>
      )}

      {GROUPS.map((group) => {
        const items = PARTS.filter((p) => p.group === group.id && matches(t(p.label)));
        const links =
          group.id === "use"
            ? (
                [
                  { to: "/garage", icon: "garage", label: garageLabel },
                  { to: "/saved", icon: "bookmark", label: savedLabel },
                ] as const
              ).filter((l) => matches(l.label))
            : group.id === "about"
              ? aboutLinks.filter((l) => matches(l.label))
              : [];
        if (items.length === 0 && links.length === 0) return null;
        return (
          <section key={group.id}>
            <h2 className="settings__group">{t(group.label)}</h2>
            <ul className="rows">
              {items.map(row)}
              {links.map((l) => (
                <li key={l.to}>
                  <Link to={l.to} className="row-link">
                    <Icon name={l.icon} size={22} />
                    <span className="row-link__label">{l.label}</span>
                    <span className="row-link__chevron" aria-hidden="true">
                      ›
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        );
      })}

      {matches(signOutLabel) && (
        <ul className="rows settings__out">
          <li>
            <button type="button" className="row-link row-link--danger" onClick={() => setConfirm(true)}>
              <Icon name="logout" size={22} />
              <span className="row-link__label">{signOutLabel}</span>
            </button>
          </li>
        </ul>
      )}
      {q &&
        PARTS.every((p) => !matches(t(p.label))) &&
        !matches(garageLabel) &&
        !matches(savedLabel) &&
        !matches(signOutLabel) &&
        aboutLinks.every((l) => !matches(l.label)) && <p className="field__hint">{t("settings.noMatch")}</p>}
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

/** Light or dark look (ADR 0072). Dark is Revo's own look; the choice stays on this device. */
function ThemePicker() {
  const { t } = useI18n();
  const [theme, setTheme] = useThemeChoice();
  return (
    <ul className="rows" role="radiogroup" aria-label={t("theme.title")}>
      {THEMES.map((option) => (
        <li key={option}>
          <button
            type="button"
            role="radio"
            aria-checked={theme === option}
            className="row-link"
            onClick={() => setTheme(option)}
          >
            <span className="row-link__label">{t(`theme.${option}`)}</span>
            <span className="radio-dot" aria-hidden="true" />
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Download my data (ADR 0042): what's in the file, then one button. */
function DownloadData() {
  const { t } = useI18n();
  return (
    <div className="stack">
      <p>{t("data.intro")}</p>
      <p className="field__hint">{t("data.notIncluded")}</p>
      <a className="button button--signal button--block" href="/api/v1/people/me/export" download>
        {t("data.download")}
      </a>
    </div>
  );
}
