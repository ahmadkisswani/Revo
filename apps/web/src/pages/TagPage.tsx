import { normalizeTag } from "@revo/contracts";
import { Link, useParams } from "react-router";
import { useTagPosts } from "../api/posts";
import { LoadMore } from "../components/LoadMore";
import { PostCard } from "../components/PostCard";
import { useI18n } from "../i18n";

/** Everyone's public posts with one hashtag, newest first (ADR 0038). */
export function TagPage() {
  const { t } = useI18n();
  const tag = normalizeTag(useParams().tag ?? "") ?? "";
  const list = useTagPosts(tag);
  const items = list.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <>
      <header className="topbar">
        <Link to="/search" className="topbar__back">
          {t("app.back")}
        </Link>
        <h1 className="topbar__title" dir="auto">
          #{tag}
        </h1>
        <span aria-hidden="true" />
      </header>
      <section className="page__body">
        <Link to={`/post/new?tag=${encodeURIComponent(tag)}`} className="button button--soft tag-page__post">
          {t("tags.postWith").replace("{tag}", `#${tag}`)}
        </Link>
        {!tag && <p className="notice">{t("error.tag.invalid")}</p>}
        {tag && list.isPending && <div className="skeleton post post--skeleton" aria-busy="true" />}
        {list.isError && <p className="notice">{t("error.generic")}</p>}
        {list.isSuccess && items.length === 0 && <p className="field__hint">{t("tags.none")}</p>}
        {items.map((post) => (
          <PostCard key={post.id} post={post} />
        ))}
        <LoadMore
          hasMore={!!list.hasNextPage}
          loading={list.isFetchingNextPage}
          onMore={() => list.fetchNextPage()}
        />
      </section>
    </>
  );
}
