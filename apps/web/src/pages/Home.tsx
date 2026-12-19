import { useState } from "react";
import { Link } from "react-router";
import { useFeed } from "../api/posts";
import { useSession } from "../api/session";
import { Icon } from "../components/Icon";
import { PasskeyNudge } from "../components/PasskeysPanel";
import { PostCard } from "../components/PostCard";
import { useI18n } from "../i18n";
import { Avatar } from "../components/Avatar";

/** Home is the feed: the newest posts from the whole community. */
export function Home() {
  const { t } = useI18n();
  const { data: user } = useSession();
  const [scope, setScope] = useState<"everyone" | "following">(() => {
    try {
      return localStorage.getItem("revo.feedScope") === "following" ? "following" : "everyone";
    } catch {
      return "everyone";
    }
  });
  const choose = (next: "everyone" | "following") => {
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
        <PasskeyNudge />
        <Link to="/post/new" className="composer-prompt">
          <Avatar id={user?.id} name={user?.displayName} size="small" />
          <span>{t("posts.prompt")}</span>
          <Icon name="plus" size={20} />
        </Link>

        <div className="chips" role="tablist" aria-label={t("tabs.home")}>
          {(["everyone", "following"] as const).map((item) => (
            <button
              key={item}
              type="button"
              role="tab"
              aria-selected={scope === item}
              className="chip"
              onClick={() => choose(item)}
            >
              {t(item === "everyone" ? "feed.everyone" : "feed.following")}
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
        {posts.map((post) => (
          <PostCard key={post.id} post={post} />
        ))}
        {feed.hasNextPage && (
          <button
            type="button"
            className="button button--block"
            onClick={() => feed.fetchNextPage()}
            disabled={feed.isFetchingNextPage}
          >
            {t("market.more")}
          </button>
        )}
      </section>
    </>
  );
}
