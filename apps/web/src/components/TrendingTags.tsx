import { Link } from "react-router";
import { useTrendingTags } from "../api/posts";
import { useI18n } from "../i18n";

/** "Trending": the hashtags most people are using this week (ADR 0038). Hidden when there are none. */
export function TrendingTags() {
  const { t, tn } = useI18n();
  const trending = useTrendingTags();
  const tags = trending.data?.tags ?? [];
  if (tags.length === 0) return null;
  return (
    <section className="trending" aria-labelledby="trending-title">
      <h2 id="trending-title" className="search-section__title">
        {t("tags.trending")}
      </h2>
      <ol className="trending__list">
        {tags.map((tag) => (
          <li key={tag.tag}>
            <Link to={`/tags/${encodeURIComponent(tag.tag)}`} className="trending__tag">
              <strong dir="auto">#{tag.tag}</strong>
              <small>{tn("tags.people", tag.people)}</small>
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}
