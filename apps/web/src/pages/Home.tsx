import { LoadMore } from "../components/LoadMore";
import { Fragment, useState } from "react";
import { PeopleSuggestions } from "../components/PeopleSuggestions";
import { Link } from "react-router";
import { useFeed } from "../api/posts";
import { useSession } from "../api/session";
import { Icon } from "../components/Icon";
import { PasskeyNudge } from "../components/PasskeysPanel";
import { PublicLinksAsk } from "../components/PublicLinks";
import { PostCard } from "../components/PostCard";
import { useI18n } from "../i18n";
import { Avatar } from "../components/Avatar";

type Scope = "foryou" | "following";

/** Home is the feed: For you (picked for you, ADR 0023) or the people you follow. */
export function Home() {
  const { t } = useI18n();
  const { data: user } = useSession();
  const [scope, setScope] = useState<Scope>(() => {
    try {
      return localStorage.getItem("revo.feedScope") === "following" ? "following" : "foryou";
    } catch {
      return "foryou";
    }
  });
  const choose = (next: Scope) => {
    setScope(next);
    try {
      localStorage.setItem("revo.feedScope", next);
    } catch {
      // only for this visit
    }
  };
  const feed = useFeed(scope);
  const posts = feed.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <>
      <header className="topbar topbar--brand">
        <span className="wordmark">REVO</span>
        <span className="topbar__actions">
          <Link to="/search" className="icon-button" aria-label={t("search.open")}>
            <Icon name="search" size={22} />
          </Link>
          <Link to="/post/new" className="button button--signal button--small">
            <Icon name="plus" size={18} />
            {t("posts.new")}
          </Link>
        </span>
      </header>
      <section className="page__body feed">
        <PublicLinksAsk />
        <PasskeyNudge />
        <Link to="/post/new" className="composer-prompt">
          <Avatar id={user?.id} name={user?.displayName} size="small" />
          <span>{t("posts.prompt")}</span>
          <Icon name="plus" size={20} />
        </Link>
        <nav className="shortcuts" aria-label={t("me.quick")}>
          <Link to="/questions" className="shortcut">
            <Icon name="comment" size={20} />
            <span>{t("ask.shortcut")}</span>
          </Link>
          <Link to="/groups" className="shortcut">
            <Icon name="people" size={20} />
            <span>{t("group.title")}</span>
          </Link>
        </nav>

        <div className="chips" role="tablist" aria-label={t("tabs.home")}>
          {(["foryou", "following"] as const).map((item) => (
            <button
              key={item}
              type="button"
              role="tab"
              aria-selected={scope === item}
              className="chip"
              onClick={() => choose(item)}
            >
              {t(item === "foryou" ? "feed.foryou" : "feed.following")}
            </button>
          ))}
        </div>

        {feed.isPending && (
          <div aria-busy="true" className="stack">
            <div className="skeleton post post--skeleton" />
            <div className="skeleton post post--skeleton" />
          </div>
        )}
        {feed.isError && (
          <div className="stack">
            <p className="notice" role="alert">
              {t("error.generic")}
            </p>
            <button className="button" type="button" onClick={() => feed.refetch()}>
              {t("app.retry")}
            </button>
          </div>
        )}
        {feed.isSuccess && posts.length === 0 && (
          <div className="empty">
            <Icon name="post" size={40} />
            <h1 className="empty__title">
              {t(scope === "following" ? "feed.followingEmpty" : "posts.empty")}
            </h1>
            <p className="empty__text">
              {t(scope === "following" ? "feed.followingEmptyText" : "posts.emptyText")}
            </p>
            <Link to="/post/new" className="button button--primary">
              {t("posts.new")}
            </Link>
          </div>
        )}
        {posts.map((post, index) => (
          <Fragment key={post.id}>
            <PostCard post={post} trackViews />
            {/* People to follow, after the 4th post (or at the end of a short feed). */}
            {scope === "foryou" && (index === 3 || (index === posts.length - 1 && index < 3)) && (
              <PeopleSuggestions />
            )}
          </Fragment>
        ))}
        <LoadMore
          hasMore={!!feed.hasNextPage}
          loading={feed.isFetchingNextPage}
          onMore={() => feed.fetchNextPage()}
        />
      </section>
    </>
  );
}
