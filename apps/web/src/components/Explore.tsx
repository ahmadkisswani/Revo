import { Link } from "react-router";
import { useState } from "react";
import { useExplore, useExploreTopics } from "../api/explore";
import { useI18n } from "../i18n";
import { photoSources, SIZES } from "../lib/photos";
import { Icon } from "./Icon";
import { LoadMore } from "./LoadMore";

/**
 * Explore (ADR 0050): topic chips and a square grid of popular photo posts from everyone. The
 * topics, the order and what is left out all come from the server; this only draws them.
 */
export function Explore() {
  const { t, tn, language } = useI18n();
  const [topic, setTopic] = useState("all");
  const topics = useExploreTopics().data?.topics ?? [];
  const explore = useExplore(topic);
  const items = explore.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <section className="explore" aria-labelledby="explore-title">
      <h2 id="explore-title" className="search-section__title">
        {t("explore.title")}
      </h2>
      {topics.length > 0 && (
        <div className="chips" role="group" aria-label={t("explore.topics")}>
          {topics.map((item) => (
            <button
              key={item.id}
              type="button"
              className="chip"
              aria-pressed={topic === item.id}
              onClick={() => setTopic(item.id)}
            >
              <span dir="auto">{item.label[language]}</span>
            </button>
          ))}
        </div>
      )}
      {explore.isPending && (
        <div className="explore__grid" aria-busy="true">
          {Array.from({ length: 9 }, (_, i) => (
            <span key={i} className="explore__cell skeleton" />
          ))}
        </div>
      )}
      {explore.isError && <p className="notice">{t("error.generic")}</p>}
      {explore.isSuccess && items.length === 0 && (
        <p className="field__hint" role="status">
          {t("explore.empty")}
        </p>
      )}
      {items.length > 0 && (
        <ul className="explore__grid">
          {items.map((item) => (
            <li key={item.postId}>
              <Link
                to={`/posts/${item.postId}`}
                className="explore__cell"
                aria-label={tn("explore.open", item.likeCount)}
              >
                <img {...photoSources(item.photoUrl, SIZES.explore)} alt="" loading="lazy" decoding="async" />
                {item.photoCount > 1 && (
                  <span className="explore__more" title={t("explore.morePhotos")}>
                    <Icon name="image" size={16} />
                  </span>
                )}
              </Link>
            </li>
          ))}
        </ul>
      )}
      <LoadMore
        hasMore={Boolean(explore.hasNextPage)}
        loading={explore.isFetchingNextPage}
        onMore={() => explore.fetchNextPage()}
      />
    </section>
  );
}
