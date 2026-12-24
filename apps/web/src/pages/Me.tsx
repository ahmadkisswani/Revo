import { GooglePhotoOffer } from "../components/GooglePhotoOffer";
import { CompleteProfile } from "../components/CompleteProfile";
import { useState } from "react";
import { Link } from "react-router";
import { useMyProfile, useSetAvatar } from "../api/people";
import { useSession } from "../api/session";
import { Avatar } from "../components/Avatar";
import { Icon } from "../components/Icon";
import { prepareAvatar } from "../lib/image";
import { useI18n } from "../i18n";
import { requestErrors } from "./form-errors";
import { PersonGarage, PersonListings, PersonPosts, TABS, type Tab } from "./ProfilePage";

/**
 * Me: your own profile, the way others see it, with the tools to change it.
 * Phones: one column. Computers: your card stays on the left, your posts on the right.
 * Everything else lives in Settings (the gear).
 */
export function Me() {
  const { t, error, tn } = useI18n();
  const { data: user } = useSession();
  const profile = useMyProfile();
  const avatar = useSetAvatar(user?.id);
  const [tab, setTab] = useState<Tab>("posts");
  const [copied, setCopied] = useState(false);

  if (!user) return null;
  const p = profile.data;
  const name = p?.displayName ?? user.displayName;

  async function share() {
    const url = `${location.origin}/people/${user!.id}`;
    try {
      if (navigator.share) await navigator.share({ title: name, url });
      else {
        await navigator.clipboard.writeText(url);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }
    } catch {
      // Closed the share sheet: nothing to do.
    }
  }

  return (
    <>
      <header className="topbar">
        <Link to="/search?tab=people" className="icon-button" aria-label={t("me.findPeople")}>
          <Icon name="search" size={22} />
        </Link>
        <h1 className="topbar__title me-profile__handle" dir="ltr">
          @{user.username}
        </h1>
        {user?.isAdmin && (
          <Link to="/admin" className="button button--small">
            {t("admin.title")}
          </Link>
        )}
        <Link to="/settings" className="icon-button" aria-label={t("settings.title")}>
          <Icon name="settings" size={24} />
        </Link>
      </header>
      <div className="page__body me-profile">
        <aside className="me-profile__card avatar-edit">
          <div className="ig-head">
            <label
              className="me-profile__photo"
              aria-label={t(p?.avatarUrl ? "me.changePhoto" : "me.addPhoto")}
            >
              <Avatar id={user.id} name={name} size="large" />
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
            <div className="ig-head__info">
              <h2 className="me-profile__name" dir="auto">
                {name}
              </h2>
              <ul className="ig-stats">
                <li>
                  <strong>{p?.postsCount ?? 0}</strong>
                  <span>{tn("count.posts", p?.postsCount ?? 0)}</span>
                </li>
                <li>
                  <Link to={`/people/${user.id}/followers`}>
                    <strong>{p?.followersCount ?? 0}</strong>
                    <span>{tn("count.followers", p?.followersCount ?? 0)}</span>
                  </Link>
                </li>
                <li>
                  <Link to={`/people/${user.id}/following`}>
                    <strong>{p?.followingCount ?? 0}</strong>
                    <span>{t("profile.followingLabel")}</span>
                  </Link>
                </li>
              </ul>
            </div>
          </div>
          {p?.bio && (
            <p className="me-profile__bio" dir="auto">
              {p.bio}
            </p>
          )}
          {avatar.isPending && <p className="field__hint">{t("me.saving")}</p>}
          {avatar.isError && (
            <p className="field__error" role="alert">
              {error(Object.values(requestErrors(avatar.error))[0] ?? "generic")}
            </p>
          )}
          <div className="me-profile__actions">
            <Link to="/settings/profile" className="button button--soft button--small">
              {t("me.editShort")}
            </Link>
            <button type="button" className="button button--soft button--small" onClick={share}>
              {copied ? t("me.copied") : t("me.shareShort")}
            </button>
          </div>
          <GooglePhotoOffer />
          <CompleteProfile />
        </aside>

        <section className="me-profile__content">
          <div className="ig-tabs" role="tablist" aria-label={t("me.tabs")}>
            {TABS.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={tab === item.id}
                aria-label={t(item.label)}
                className="ig-tabs__tab"
                onClick={() => setTab(item.id)}
              >
                <Icon name={item.icon} size={26} />
              </button>
            ))}
          </div>
          {tab === "posts" && <PersonPosts id={user.id} />}
          {tab === "garage" && (
            <>
              <Link to="/garage" className="button button--outline me-profile__manage">
                <Icon name="garage" size={18} /> {t("garage.title")}
              </Link>
              <PersonGarage id={user.id} />
            </>
          )}
          {tab === "market" && <PersonListings id={user.id} />}
        </section>
      </div>
    </>
  );
}
