import { Icon, type IconName } from "../components/Icon";
import { ReportSheet } from "../components/ReportSheet";
import { useOpenChat } from "../api/chats";
import { LoadMore } from "../components/LoadMore";
import { useState } from "react";
import { Link, useParams, useNavigate } from "react-router";
import { usePersonCars } from "../api/garage";
import { usePersonListings } from "../api/market";
import { MoreMenu } from "../components/MoreMenu";
import { useProfile, useToggleBlock, useToggleFollow } from "../api/people";
import { usePeoplePosts } from "../api/posts";
import { useSession } from "../api/session";
import { CarCard } from "../components/CarCard";
import { ListingCard } from "../components/ListingCard";
import { PostCard } from "../components/PostCard";
import { useI18n } from "../i18n";
import type { MessageKey } from "../i18n/en";
import { Avatar } from "../components/Avatar";

export type Tab = "posts" | "garage" | "market";
export const TABS: { id: Tab; label: MessageKey; icon: IconName }[] = [
  { id: "posts", label: "profile.posts", icon: "image" },
  { id: "garage", label: "profile.garage", icon: "garage" },
  { id: "market", label: "profile.forSale", icon: "market" },
];

/** A person's page: who they are, follow them, and their posts, garage and listings. */
export function ProfilePage() {
  const { t, tn } = useI18n();
  const { id = "" } = useParams();
  const { data: me } = useSession();
  const profile = useProfile(id);
  const follow = useToggleFollow(id);
  const block = useToggleBlock(id);
  const [confirmBlock, setConfirmBlock] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [tab, setTab] = useState<Tab>("posts");
  const isMe = me?.id === id;
  const openChat = useOpenChat();
  const navigate = useNavigate();
  const p = profile.data;

  return (
    <>
      <header className="topbar">
        <Link to="/home" className="topbar__back">
          {t("app.back")}
        </Link>
        <h1 className="topbar__title me-profile__handle" dir="ltr">
          {p ? `@${p.username}` : ""}
        </h1>
        {p && !isMe ? (
          <MoreMenu
            label={t("profile.more")}
            items={[
              p.blockedByMe
                ? { label: t("block.unblock"), onSelect: () => block.mutate(false) }
                : { label: t("block.block"), danger: true, onSelect: () => setConfirmBlock(true) },
              { label: t("report.report"), danger: true, onSelect: () => setReporting(true) },
            ]}
          />
        ) : (
          <span aria-hidden="true" />
        )}
      </header>
      <section className="page__body profile">
        {profile.isPending && <div className="skeleton profile__head" aria-busy="true" />}
        {profile.isError && <p className="notice">{t("profile.notFound")}</p>}
        {p && (
          <div className="me-profile__card profile-card">
            <div className="ig-head">
              <Avatar id={p.id} name={p.displayName} url={p.avatarUrl} size="large" />
              <div className="ig-head__info">
                <h2 className="me-profile__name" dir="auto">
                  {p.displayName}
                </h2>
                <ul className="ig-stats">
                  <li>
                    <strong>{p.postsCount ?? 0}</strong>
                    <span>{tn("count.posts", p.postsCount ?? 0)}</span>
                  </li>
                  <li>
                    <Link to={`/people/${id}/followers`}>
                      <strong>{p.followersCount}</strong>
                      <span>{tn("count.followers", p.followersCount)}</span>
                    </Link>
                  </li>
                  <li>
                    <Link to={`/people/${id}/following`}>
                      <strong>{p.followingCount}</strong>
                      <span>{t("profile.followingLabel")}</span>
                    </Link>
                  </li>
                </ul>
              </div>
            </div>
            {p.bio && (
              <p className="me-profile__bio" dir="auto">
                {p.bio}
              </p>
            )}
            {isMe ? (
              <div className="me-profile__actions">
                <Link to="/me" className="button button--soft button--small">
                  {t("me.editShort")}
                </Link>
              </div>
            ) : (
              !p.blockedByMe && (
                <div className="me-profile__actions">
                  <button
                    type="button"
                    className={`button button--small ${p.followedByMe ? "button--soft" : "button--signal"}`}
                    aria-pressed={p.followedByMe}
                    disabled={follow.isPending}
                    onClick={() => follow.mutate(!p.followedByMe)}
                  >
                    {p.followedByMe ? t("profile.followingButton") : t("profile.follow")}
                  </button>
                  <button
                    type="button"
                    className="button button--soft button--small"
                    disabled={openChat.isPending}
                    onClick={() =>
                      openChat.mutate(p.id, { onSuccess: (chat) => navigate(`/chats/${chat.id}`) })
                    }
                  >
                    {t("chat.message")}
                  </button>
                </div>
              )
            )}
          </div>
        )}

        {p && !isMe && p.blockedByMe && (
          <div className="profile__safety">
            <p className="notice notice--quiet" role="status">
              {t("block.blocked").replace("{name}", p.displayName)}
            </p>
            <button
              type="button"
              className="button button--small"
              disabled={block.isPending}
              onClick={() => block.mutate(false)}
            >
              {t("block.unblock")}
            </button>
          </div>
        )}

        {p && reporting && (
          <ReportSheet target={{ kind: "person", targetId: p.id }} onClose={() => setReporting(false)} />
        )}
        {p && confirmBlock && (
          <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="block-title">
            <button
              type="button"
              className="sheet__backdrop"
              aria-hidden="true"
              tabIndex={-1}
              onClick={() => setConfirmBlock(false)}
            />
            <div className="sheet__panel">
              <h2 id="block-title" className="sheet__title">
                {t("block.title").replace("{name}", p.displayName)}
              </h2>
              <p>{t("block.explain").replace("{name}", p.displayName)}</p>
              <button
                type="button"
                className="button button--danger button--block"
                disabled={block.isPending}
                onClick={() => block.mutate(true, { onSuccess: () => setConfirmBlock(false) })}
              >
                {t("block.yes")}
              </button>
              <button type="button" className="button button--block" onClick={() => setConfirmBlock(false)}>
                {t("app.cancel")}
              </button>
            </div>
          </div>
        )}

        {p && !p.blockedByMe && (
          <>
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
            {tab === "posts" && <PersonPosts id={id} />}
            {tab === "garage" && <PersonGarage id={id} />}
            {tab === "market" && <PersonListings id={id} />}
          </>
        )}
      </section>
    </>
  );
}

export function PersonPosts({ id }: { id: string }) {
  const { t } = useI18n();
  const posts = usePeoplePosts(id);
  const items = posts.data?.pages.flatMap((page) => page.items) ?? [];
  if (posts.isPending) return <div className="skeleton post post--skeleton" aria-busy="true" />;
  if (items.length === 0) return <p className="field__hint">{t("profile.noPosts")}</p>;
  return (
    <div className="stack">
      {items.map((post) => (
        <PostCard key={post.id} post={post} />
      ))}
      <LoadMore
        hasMore={!!posts.hasNextPage}
        loading={posts.isFetchingNextPage}
        onMore={() => posts.fetchNextPage()}
      />
    </div>
  );
}

export function PersonGarage({ id }: { id: string }) {
  const { t } = useI18n();
  const cars = usePersonCars(id);
  if (cars.isPending) return <div className="skeleton car-card" aria-busy="true" />;
  if (!cars.data?.length) return <p className="field__hint">{t("profile.noCars")}</p>;
  return (
    <div className="car-list">
      {cars.data.map((car) => (
        <CarCard key={car.id} car={car} />
      ))}
    </div>
  );
}

export function PersonListings({ id }: { id: string }) {
  const { t } = useI18n();
  const listings = usePersonListings(id);
  if (listings.isPending) return <div className="skeleton listing-card" aria-busy="true" />;
  if (!listings.data?.length) return <p className="field__hint">{t("profile.noListings")}</p>;
  return (
    <div className="listing-grid">
      {listings.data.map((listing) => (
        <ListingCard key={listing.id} listing={listing} />
      ))}
    </div>
  );
}
