import type { Listing } from "@revo/contracts";
import { Link } from "react-router";
import { useI18n } from "../i18n";
import type { MessageKey } from "../i18n/en";
import { Icon } from "./Icon";
import { SIZES, photoSources } from "../lib/photos";

export function usePrice() {
  const { t, language } = useI18n();
  return (listing: Pick<Listing, "price" | "currency" | "kind" | "rentPeriod">) => {
    const amount = new Intl.NumberFormat(language === "ar" ? "ar-JO-u-nu-latn" : "en", {
      style: "currency",
      currency: listing.currency,
      maximumFractionDigits: 0,
    }).format(listing.price);
    return listing.kind === "rent" && listing.rentPeriod
      ? `${amount} ${t(`market.per.${listing.rentPeriod}` as MessageKey)}`
      : amount;
  };
}

export function listingBadge(listing: Listing): MessageKey {
  if (listing.category === "part") return "market.part";
  return listing.kind === "rent" ? "market.forRent" : "market.forSale";
}

/** The cover photo: the listing's own gallery first, then the car's garage photo. */
export function coverOf(listing: Listing) {
  return listing.photoUrls[0] ?? listing.car?.photoUrl ?? null;
}

export function ListingCard({ listing }: { listing: Listing }) {
  const { t } = useI18n();
  const price = usePrice();
  const cover = coverOf(listing);
  const photos = listing.photoUrls.length;
  return (
    <Link to={`/market/${listing.id}`} className="listing-card">
      <div className="listing-card__photo">
        {cover ? (
          <img {...photoSources(cover, SIZES.card)} alt="" loading="lazy" decoding="async" />
        ) : (
          <Icon name={listing.category === "part" ? "part" : "car"} size={44} />
        )}
        <span className={`badge badge--${listing.category === "part" ? "part" : listing.kind}`}>
          {t(listingBadge(listing))}
        </span>
        {photos > 1 && <span className="listing-card__count">{photos}</span>}
      </div>
      <div className="listing-card__body">
        <p className="listing-card__price">{price(listing)}</p>
        <p className="listing-card__title" dir="auto">
          {listing.title}
        </p>
        <p className="listing-card__meta" dir="auto">
          {listing.city}
        </p>
      </div>
    </Link>
  );
}
