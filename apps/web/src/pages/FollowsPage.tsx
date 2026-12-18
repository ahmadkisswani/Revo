import { Link, useParams } from "react-router";
import { useFollows, useProfile } from "../api/people";
import { useI18n } from "../i18n";

/** Who follows a person, or whom they follow. */
export function FollowsPage({ direction }: { direction: "followers" | "following" }) {
  const { t } = useI18n();
  const { id = "" } = useParams();
  const profile = useProfile(id);
  const people = useFollows(id, direction);
  const items = people.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <>
      <header className="topbar">
        <Link to={`/people/${id}`} className="topbar__back">
          {t("app.back")}
        </Link>
        <h1 className="topbar__title">
          {t(direction === "followers" ? "profile.followers" : "profile.following")}
        </h1>
        <span aria-hidden="true" />
      </header>
      <section className="page__body">
        {profile.data && (
          <p className="field__hint" dir="auto">
            {profile.data.displayName}
          </p>
        )}
        {people.isSuccess && items.length === 0 && <p className="field__hint">{t("profile.nobody")}</p>}
        <ul className="conversations">
          {items.map((person) => (
            <li key={person.id}>
              <Link to={`/people/${person.id}`} className="conversation">
                <span className="avatar" aria-hidden="true">
                  {person.displayName.slice(0, 1).toUpperCase()}
                </span>
                <span className="conversation__text">
                  <strong dir="auto">{person.displayName}</strong>
                  <span className="conversation__listing" dir="ltr">
                    @{person.username}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
        {people.hasNextPage && (
          <button type="button" className="button button--block" onClick={() => people.fetchNextPage()}>
            {t("market.more")}
          </button>
        )}
      </section>
    </>
  );
}
