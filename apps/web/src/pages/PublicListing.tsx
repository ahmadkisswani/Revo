import { Link, useLocation } from "react-router";
import { usePublicListing } from "../api/public";
import { Avatar } from "../components/Avatar";
import { Gallery } from "../components/Gallery";
import { usePrice } from "../components/ListingCard";
import { useI18n } from "../i18n";
import { NotAvailable, PublicLoading } from "./PublicPage";

/** A Market listing as a visitor sees it: no phone, no message box; "join to message". */
export function PublicListingPage({ id }: { id: string }) {
  const { t } = useI18n();
  const price = usePrice();
  const { pathname } = useLocation();
  const listing = usePublicListing(id);
  if (listing.isPending) return <PublicLoading />;
  if (!listing.data) return <NotAvailable />;
  const item = listing.data;
  return (
    <article className="public-listing">
      <Gallery urls={item.photoUrls} fallback={item.category === "car" ? "car" : "part"} priority />
      <h1 className="public-listing__title" dir="auto">
        {item.title}
      </h1>
      <p className="public-listing__price">{price(item)}</p>
      <p className="public-listing__city" dir="auto">
        {item.city}
      </p>
      {item.description && (
        <p className="public-listing__text" dir="auto">
          {item.description}
        </p>
      )}
      <section className="public-listing__seller" aria-label={t("public.seller")}>
        <Avatar id={item.seller.id} name={item.seller.displayName} url={item.seller.avatarUrl} />
        <Link to={`/people/${item.seller.id}`} className="public-post__author">
          <bdi>{item.seller.displayName}</bdi>
        </Link>
      </section>
      <Link
        to={`/sign-up?next=${encodeURIComponent(pathname)}`}
        className="button button--primary button--block"
      >
        {t("public.messageSeller")}
      </Link>
    </article>
  );
}
