import type { Suggestion } from "@revo/contracts";
import { Link } from "react-router";
import { useFollowSuggestion, useHideSuggestion, useSuggestions } from "../api/foryou";
import { useI18n } from "../i18n";
import type { MessageKey } from "../i18n/en";
import { Avatar } from "./Avatar";

function useReason() {
  const { t } = useI18n();
  return (reason: Suggestion["reason"]) => {
    switch (reason.kind) {
      case "friends":
        return reason.count > 1
          ? t("suggest.friendsMany")
              .replace("{name}", reason.via)
              .replace("{n}", String(reason.count - 1))
          : t("suggest.friends").replace("{name}", reason.via);
      case "car":
        return t("suggest.car").replace("{car}", reason.car);
      case "taste":
        return t("suggest.taste");
      default:
        return t("suggest.popular");
    }
  };
}

/**
 * "Discover people": cards in a row you swipe, each with why (same car first), Follow, and ✕ to
 * never see that person suggested again.
 */
export function PeopleSuggestions({
  limit = 10,
  title = "suggest.title",
}: {
  limit?: number;
  title?: MessageKey;
}) {
  const { t } = useI18n();
  const suggestions = useSuggestions(limit);
  const follow = useFollowSuggestion();
  const hide = useHideSuggestion();
  const reasonText = useReason();
  const people = suggestions.data ?? [];
  if (people.length === 0) return null;
  return (
    <section className="suggest" aria-labelledby="suggest-title">
      <h2 id="suggest-title" className="suggest__title">
        {t(title)}
      </h2>
      <ul className="suggest__list">
        {people.map((person) => (
          <li key={person.id} className="suggest__card">
            <button
              type="button"
              className="suggest__hide"
              aria-label={t("suggest.hide").replace("{name}", person.displayName)}
              onClick={() => hide.mutate(person.id)}
            >
              <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
                <path
                  d="M6 6l12 12M18 6 6 18"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                />
              </svg>
            </button>
            <Link to={`/people/${person.id}`} className="suggest__who">
              <Avatar id={person.id} name={person.displayName} size="large" />
              <span className="suggest__name">{person.displayName}</span>
              <span className="suggest__reason">{reasonText(person.reason)}</span>
            </Link>
            <button
              type="button"
              className="button button--signal button--small"
              onClick={() => follow.mutate(person.id)}
            >
              {t("suggest.follow")}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
