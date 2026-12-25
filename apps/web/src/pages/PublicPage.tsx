import { matchPath, Navigate, useLocation } from "react-router";
import { PublicLayout } from "../layouts/PublicLayout";
import { useI18n } from "../i18n";
import { Link } from "react-router";
import { PublicListingPage } from "./PublicListing";
import { PublicPostPage } from "./PublicPost";
import { PublicProfilePage } from "./PublicProfile";

/**
 * What a signed-out visitor sees on an app address (ADR 0073): a shared post, listing or profile
 * read-only; every other page goes to the welcome page, as before.
 */
export function PublicPage() {
  const { pathname } = useLocation();
  const post = matchPath("/posts/:id", pathname);
  const listing = matchPath("/market/:id", pathname) ?? matchPath("/listings/:id", pathname);
  const person = matchPath("/people/:id", pathname);
  const id = (post ?? listing ?? person)?.params.id;
  if (!id || listing?.params.id === "new") return <Navigate to="/" replace />;
  return (
    <PublicLayout>
      {post && <PublicPostPage id={id} />}
      {listing && <PublicListingPage id={id} />}
      {person && <PublicProfilePage id={id} />}
    </PublicLayout>
  );
}

/** The same page whatever the reason (missing, removed, links off, hidden), so nothing can be probed. */
export function NotAvailable() {
  const { t } = useI18n();
  return (
    <section className="public-gone" role="status">
      <h1 className="public-gone__title">{t("public.notAvailable.title")}</h1>
      <p className="public-gone__text">{t("public.notAvailable.text")}</p>
      <Link to="/" className="button">
        {t("public.toHome")}
      </Link>
    </section>
  );
}

export function PublicLoading() {
  const { t } = useI18n();
  return (
    <div className="public-loading" aria-busy="true">
      <span className="visually-hidden">{t("app.loading")}</span>
    </div>
  );
}
