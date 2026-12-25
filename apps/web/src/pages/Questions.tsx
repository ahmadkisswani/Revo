import { POPULAR_MAKES } from "@revo/contracts";
import { EmptyState } from "../components/EmptyState";
import { useState } from "react";
import { Link } from "react-router";
import { useQuestions } from "../api/posts";
import { Icon } from "../components/Icon";
import { LoadMore } from "../components/LoadMore";
import { PostCard } from "../components/PostCard";
import { useDebounced } from "../hooks/useDebounced";
import { useI18n } from "../i18n";

/** Ask the community (ADR 0033): car questions, answered by people who know. */
export function Questions() {
  const { t } = useI18n();
  const [filter, setFilter] = useState<"all" | "unanswered">("all");
  const [make, setMake] = useState("");
  const topic = useDebounced(make.trim(), 300);
  const list = useQuestions(filter, topic);
  const items = list.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <>
      <header className="topbar">
        <Link to="/home" className="topbar__back">
          {t("app.back")}
        </Link>
        <h1 className="topbar__title">{t("ask.title")}</h1>
        <span aria-hidden="true" />
      </header>
      <section className="page__body">
        <Link to="/post/new?question=1" className="ask-cta">
          <Icon name="comment" size={22} />
          <span>
            <strong>{t("ask.cta")}</strong>
            <small>{t("ask.ctaText")}</small>
          </span>
        </Link>

        <div className="chips" role="tablist">
          {(["all", "unanswered"] as const).map((f) => (
            <button
              key={f}
              type="button"
              role="tab"
              aria-selected={filter === f}
              className="chip"
              onClick={() => setFilter(f)}
            >
              {t(f === "all" ? "ask.all" : "ask.unanswered")}
            </button>
          ))}
        </div>
        <label className="group-search ask-filter">
          <Icon name="car" size={20} />
          <input
            type="search"
            list="ask-makes"
            value={make}
            onChange={(e) => setMake(e.target.value)}
            placeholder={t("ask.byMake")}
            aria-label={t("ask.byMake")}
            maxLength={40}
          />
          <datalist id="ask-makes">
            {POPULAR_MAKES.map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
        </label>

        {list.isPending && <div className="skeleton post post--skeleton" aria-busy="true" />}
        {list.isError && <p className="notice">{t("error.generic")}</p>}
        {list.isSuccess && items.length === 0 && (
          <EmptyState icon="comment" title={filter === "unanswered" ? t("ask.noneOpen") : t("ask.none")} />
        )}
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
