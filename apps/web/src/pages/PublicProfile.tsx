import { usePublicProfile } from "../api/public";
import { Avatar } from "../components/Avatar";
import { useI18n } from "../i18n";
import { NotAvailable, PublicLoading } from "./PublicPage";
import { PublicPostCard } from "./PublicPost";

/** A profile as a visitor sees it: name, cars and posts. No followers, groups or bio. */
export function PublicProfilePage({ id }: { id: string }) {
  const { t } = useI18n();
  const profile = usePublicProfile(id);
  if (profile.isPending) return <PublicLoading />;
  if (!profile.data) return <NotAvailable />;
  const { person, cars, posts } = profile.data;
  return (
    <div className="public-profile">
      <header className="public-profile__head">
        <Avatar id={person.id} name={person.displayName} url={person.avatarUrl} size="large" />
        <h1 className="public-profile__name">
          <bdi>{person.displayName}</bdi>
        </h1>
        <p className="public-profile__handle">
          <bdi dir="ltr">@{person.username}</bdi>
        </p>
      </header>
      {cars.length > 0 && (
        <section className="public-profile__section">
          <h2 className="public-profile__label">{t("public.cars")}</h2>
          <ul className="public-cars">
            {cars.map((car) => (
              <li key={car.id} className="public-car">
                {car.photoUrl ? (
                  <img className="public-car__photo" src={`${car.photoUrl}?w=640`} alt="" loading="lazy" />
                ) : (
                  <span className="public-car__photo" aria-hidden="true" />
                )}
                <span className="public-car__title">
                  <bdi>{car.title}</bdi>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="public-profile__section">
        <h2 className="public-profile__label">{t("public.posts")}</h2>
        {posts.length === 0 && <p className="public-profile__empty">{t("public.noPosts")}</p>}
        {posts.map((post) => (
          <PublicPostCard key={post.id} post={post} />
        ))}
      </section>
    </div>
  );
}
