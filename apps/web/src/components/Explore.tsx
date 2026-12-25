import { Link } from "react-router";
import { Fragment, useState, type ReactNode } from "react";
import { useExplore, useExploreTopics } from "../api/explore";
import { useI18n } from "../i18n";
import { photoSources, SIZES } from "../lib/photos";
import { Icon } from "./Icon";
import { LoadMore } from "./LoadMore";

/** Something shown across the whole grid after a number of photos (e.g. people to follow). */
export interface ExploreBreak {
  key: string;
  after: number;
  node: ReactNode;
}

/**
 * Explore (ADR 0050, 0059): topic chips and a square grid of popular photo posts from everyone,
 * first on the Search page like other apps. `breaks` put rows such as trending tags between the
 * photos (after full rows: 12 is 4 rows of 3 on phones, 3 rows of 4 on wider screens); with fewer
 * photos they come after the grid, and they show while the grid loads or when it fails. The
 * topics, the order and what is left out all come from the server; this only draws them.
 */
export function Explore({ breaks = [] }: { breaks?: ExploreBreak[] }) {
  const { t, tn, language } = useI18n();
  const [topic, setTopic] = useState("all");
  const topics = useExploreTopics().data?.topics ?? [];
  const explore = useExplore(topic);
  const items = explore.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <section className="explore" aria-labelledby="explore-title">
      <h2 id="explore-title" className="visually-hidden">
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
          {items.map((item, index) => (
            <Fragment key={item.postId}>
              {breaks
                .filter((row) => row.after === index && index > 0)
                .map((row) => (
                  <li key={row.key} className="explore__break">
                    {row.node}
                  </li>
                ))}
              <li>
                <Link
                  to={`/posts/${item.postId}`}
                  className="explore__cell"
                  aria-label={tn("explore.open", item.likeCount)}
                >
                  <img
                    {...photoSources(item.photoUrl, SIZES.explore)}
                    alt=""
                    loading="lazy"
                    decoding="async"
                  />
                  {item.photoCount > 1 && (
                    <span className="explore__more" title={t("explore.morePhotos")}>
                      <Icon name="image" size={16} />
                    </span>
                  )}
                </Link>
              </li>
            </Fragment>
          ))}
          {breaks
            .filter((row) => row.after >= items.length && !explore.hasNextPage)
            .map((row) => (
              <li key={row.key} className="explore__break">
                {row.node}
              </li>
            ))}
        </ul>
      )}
      {/* No photos to put them between (still loading, failed or empty): trending tags and people
          come from their own calls, so they still show, under the grid. */}
      {items.length === 0 &&
        breaks.map((row) => (
          <div key={row.key} className="explore__break">
            {row.node}
          </div>
        ))}
      <LoadMore
        hasMore={Boolean(explore.hasNextPage)}
        loading={explore.isFetchingNextPage}
        onMore={() => explore.fetchNextPage()}
      />
    </section>
  );
}
