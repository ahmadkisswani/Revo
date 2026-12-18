import { Link } from "react-router";
import { useFeed } from "../api/posts";
import { useSession } from "../api/session";
import { Icon } from "../components/Icon";
import { PasskeyNudge } from "../components/PasskeysPanel";
import { PostCard } from "../components/PostCard";
import { useI18n } from "../i18n";

/** Home is the feed: the newest posts from the whole community. */
export function Home() {
  const { t } = useI18n();
  const { data: user } = useSession();
  const feed = useFeed();
  const posts = feed.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <>
      <header className="topbar topbar--brand">
        <span className="wordmark">REVO</span>
        <Link to="/post/new" className="button button--signal button--small">
          <Icon name="plus" size={18} />
          {t("posts.new")}
        </Link>
      </header>
      <section className="page__body feed">
        <PasskeyNudge />
        <Link to="/post/new" className="composer-prompt">
          <span className="avatar avatar--small" aria-hidden="true">
            {user?.displayName.slice(0, 1).toUpperCase()}
          </span>
          <span>{t("posts.prompt")}</span>
          <Icon name="plus" size={20} />
        </Link>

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
            <h1 className="empty__title">{t("posts.empty")}</h1>
            <p className="empty__text">{t("posts.emptyText")}</p>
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
