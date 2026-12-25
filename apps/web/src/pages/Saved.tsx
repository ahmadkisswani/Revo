import { useState } from "react";
import { EmptyState } from "../components/EmptyState";
import { Link } from "react-router";
import { useSavedListings } from "../api/market";
import { useSavedPosts } from "../api/posts";
import { ListingCard } from "../components/ListingCard";
import { LoadMore } from "../components/LoadMore";
import { PostCard } from "../components/PostCard";
import { useI18n } from "../i18n";

type Tab = "posts" | "market";

/** Posts and listings I saved. Private: only I see this page (ADR 0045). */
export function Saved() {
  const { t } = useI18n();
  const [tab, setTab] = useState<Tab>("posts");

  return (
    <>
      <header className="topbar">
        <Link to="/settings" className="topbar__back">
          {t("app.back")}
        </Link>
        <h1 className="topbar__title">{t("saved.title")}</h1>
        <span aria-hidden="true" />
      </header>
      <section className="page__body">
        <p className="field__hint">{t("saved.private")}</p>
        <div className="chips" role="tablist" aria-label={t("saved.title")}>
          {(["posts", "market"] as const).map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              className="chip"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
            >
              {t(id === "posts" ? "saved.posts" : "saved.market")}
            </button>
          ))}
        </div>
        {tab === "posts" ? <SavedPosts /> : <SavedListings />}
      </section>
    </>
  );
}

function SavedPosts() {
  const { t } = useI18n();
  const list = useSavedPosts();
  const items = list.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <>
      {list.isPending && <div className="skeleton post post--skeleton" aria-busy="true" />}
      {list.isError && <p className="notice">{t("error.generic")}</p>}
      {list.isSuccess && items.length === 0 && (
        <EmptyState
          icon="bookmark"
          title={t("empty.savedTitle")}
          text={t("saved.nonePosts")}
          action={{ to: "/home", label: t("empty.findPosts") }}
        />
      )}
      {items.map((post) => (
        <PostCard key={post.id} post={post} />
      ))}
      <LoadMore
        hasMore={!!list.hasNextPage}
        loading={list.isFetchingNextPage}
        onMore={() => list.fetchNextPage()}
      />
    </>
  );
}

function SavedListings() {
  const { t } = useI18n();
  const list = useSavedListings();
  const items = list.data ?? [];
  return (
    <>
      {list.isPending && <div className="skeleton post post--skeleton" aria-busy="true" />}
      {list.isError && <p className="notice">{t("error.generic")}</p>}
      {list.isSuccess && items.length === 0 && (
        <EmptyState
          icon="market"
          title={t("empty.savedTitle")}
          text={t("saved.noneMarket")}
          action={{ to: "/market", label: t("empty.browseMarket") }}
        />
      )}
      {items.length > 0 && (
        <div className="listing-grid">
          {items.map((listing) => (
            <ListingCard key={listing.id} listing={listing} />
          ))}
        </div>
      )}
    </>
  );
}
