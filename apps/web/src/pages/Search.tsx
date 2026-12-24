import { normalizeTag } from "@revo/contracts";
import { TrendingTags } from "../components/TrendingTags";
import { Explore } from "../components/Explore";
import { PeopleSuggestions } from "../components/PeopleSuggestions";
import { SEARCH_MAX_CHARS, SEARCH_MIN_CHARS, type PersonResult, type SearchTab } from "@revo/contracts";
import { useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { useSearch } from "../api/search";
import { Avatar } from "../components/Avatar";
import { Icon } from "../components/Icon";
import { ListingCard } from "../components/ListingCard";
import { PostCard } from "../components/PostCard";
import { useDebounced } from "../hooks/useDebounced";
import { useI18n } from "../i18n";
import type { MessageKey } from "../i18n/en";

const TABS: { tab: SearchTab; label: MessageKey }[] = [
  { tab: "all", label: "search.all" },
  { tab: "posts", label: "search.posts" },
  { tab: "people", label: "search.people" },
  { tab: "listings", label: "search.listings" },
];

/** Posts, people and listings by words and by meaning (ADR 0017). The search lives in the address. */
export function Search() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab = (TABS.some((item) => item.tab === params.get("tab")) ? params.get("tab") : "all") as SearchTab;
  const [text, setText] = useState(params.get("q") ?? "");
  const query = useDebounced(text.trim(), 250);
  const results = useSearch(query, tab);

  // Keeps the address in step, so Back and sharing a link show the same search.
  useEffect(() => {
    if ((params.get("q") ?? "") === query) return;
    const next = new URLSearchParams(params);
    if (query) next.set("q", query);
    else next.delete("q");
    setParams(next, { replace: true });
  }, [query, params, setParams]);

  const pages = results.data?.pages ?? [];
  const posts = pages.flatMap((page) => page.posts);
  const people = pages.flatMap((page) => page.people);
  const listings = pages.flatMap((page) => page.listings);
  const nothing = results.isSuccess && posts.length + people.length + listings.length === 0;
  const ready = query.length >= SEARCH_MIN_CHARS;
  // Typing "#something" offers that tag's page first (ADR 0038).
  const tagSearch = query.startsWith("#") ? normalizeTag(query.slice(1)) : null;

  const choose = (next: SearchTab) => {
    const copy = new URLSearchParams(params);
    copy.set("tab", next);
    setParams(copy, { replace: true });
  };

  return (
    <>
      <header className="topbar search-bar">
        <button type="button" className="topbar__back" onClick={() => navigate(-1)}>
          {t("app.back")}
        </button>
        <label className="search-bar__field">
          <span className="visually-hidden">{t("search.label")}</span>
          <Icon name="search" size={18} />
          <input
            type="search"
            enterKeyHint="search"
            autoFocus
            dir="auto"
            maxLength={SEARCH_MAX_CHARS}
            placeholder={t("search.placeholder")}
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
        </label>
      </header>
      <section className="page__body">
        {query && (
          <div className="chips" role="tablist" aria-label={t("search.label")}>
            {TABS.map((item) => (
              <button
                key={item.tab}
                type="button"
                role="tab"
                aria-selected={tab === item.tab}
                className="chip"
                onClick={() => choose(item.tab)}
              >
                {t(item.label)}
              </button>
            ))}
          </div>
        )}

        {query && !ready && <p className="field__hint">{t("search.hint")}</p>}
        {/* Before typing: Explore first, like other apps; tags and people sit between its rows. */}
        {!query && (
          <Explore
            breaks={[
              { key: "trending", after: 12, node: <TrendingTags /> },
              { key: "people", after: 24, node: <PeopleSuggestions /> },
            ]}
          />
        )}
        {tagSearch && (
          <Link to={`/tags/${encodeURIComponent(tagSearch)}`} className="trending__tag trending__tag--wide">
            <strong dir="auto">#{tagSearch}</strong>
            <small>{t("tags.see")}</small>
          </Link>
        )}
        {ready && results.isPending && <div className="skeleton post post--skeleton" aria-busy="true" />}
        {results.isError && <p className="notice">{t("error.generic")}</p>}
        {ready && nothing && (
          <p className="field__hint" role="status">
            {t("search.nothing").replace("{q}", query)}
          </p>
        )}

        {people.length > 0 && (
          <Section title={tab === "all" ? t("search.people") : null}>
            <ul className="conversations">
              {people.map((person) => (
                <PersonRow key={person.id} person={person} />
              ))}
            </ul>
          </Section>
        )}
        {listings.length > 0 && (
          <Section title={tab === "all" ? t("search.listings") : null}>
            <div className="listing-grid">
              {listings.map((listing) => (
                <ListingCard key={listing.id} listing={listing} />
              ))}
            </div>
          </Section>
        )}
        {posts.length > 0 && (
          <Section title={tab === "all" ? t("search.posts") : null}>
            <div className="feed">
              {posts.map((post) => (
                <PostCard key={post.id} post={post} />
              ))}
            </div>
          </Section>
        )}

        {tab === "all" && ready && !nothing && results.isSuccess && (
          <p className="field__hint">{t("search.moreHint")}</p>
        )}
        {results.hasNextPage && (
          <button
            type="button"
            className="button button--block"
            disabled={results.isFetchingNextPage}
            onClick={() => results.fetchNextPage()}
          >
            {t("search.more")}
          </button>
        )}
      </section>
    </>
  );
}

function Section({ title, children }: { title: string | null; children: ReactNode }) {
  return (
    <section className="search-section">
      {title && <h2 className="search-section__title">{title}</h2>}
      {children}
    </section>
  );
}

function PersonRow({ person }: { person: PersonResult }) {
  const { t } = useI18n();
  return (
    <li>
      <Link to={`/people/${person.id}`} className="conversation">
        <Avatar id={person.id} name={person.displayName} />
        <span className="conversation__text">
          <strong dir="auto">{person.displayName}</strong>
          <span className="conversation__listing" dir="ltr">
            @{person.username} · {t("search.followers").replace("{n}", String(person.followersCount))}
          </span>
          {person.bio && (
            <span className="search-person__bio" dir="auto">
              {person.bio}
            </span>
          )}
        </span>
      </Link>
    </li>
  );
}
