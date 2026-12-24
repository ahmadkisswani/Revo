import { useState } from "react";
import { useCloseListing, useSavedListings, useToggleSaveListing } from "../api/market";
import { useSession } from "../api/session";
import { PeekMenu, usePeek, type PeekAction } from "./PeekMenu";
import { ReportSheet } from "./ReportSheet";
import { ShareSheet } from "./ShareSheet";
import type { Listing } from "@revo/contracts";
import { Link, useNavigate } from "react-router";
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

export function ListingCard({ listing, inPreview = false }: { listing: Listing; inPreview?: boolean }) {
  const { t } = useI18n();
  const price = usePrice();
  const navigate = useNavigate();
  const { data: me } = useSession();
  const close = useCloseListing(listing.id);
  const peek = usePeek();
  const [sharing, setSharing] = useState(false);
  const [reporting, setReporting] = useState(false);
  const cover = coverOf(listing);
  const photos = listing.photoUrls.length;
  const mine = me?.id === listing.seller.id;
  const page = `/market/${listing.id}`;
  const saved = useSavedListings().data?.some((l) => l.id === listing.id) ?? false;
  const toggleSave = useToggleSaveListing();
  const actions: PeekAction[] = [
    { label: t("share.title"), onSelect: () => setSharing(true) },
    ...(mine
      ? []
      : [
          {
            label: t(saved ? "saved.unsave" : "saved.save"),
            onSelect: () => toggleSave.mutate({ listing, saved }),
          },
        ]),
    ...(mine
      ? [
          { label: t("peek.editListing"), onSelect: () => navigate(page) },
          {
            label: t("peek.closeListing"),
            danger: true,
            confirm: t("peek.tapToClose"),
            onSelect: () => close.mutate(),
          },
        ]
      : [{ label: t("peek.messageSeller"), onSelect: () => navigate(`${page}#contact`) }]),
    {
      label: t("share.copy"),
      onSelect: () => void navigator.clipboard?.writeText(location.origin + page).catch(() => undefined),
    },
    ...(mine ? [] : [{ label: t("report.report"), danger: true, onSelect: () => setReporting(true) }]),
  ];
  return (
    <>
      <Link to={page} className="listing-card" {...(inPreview ? {} : peek.handlers)}>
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
      {peek.open && (
        <PeekMenu
          preview={<ListingCard listing={listing} inPreview />}
          actions={actions}
          onClose={peek.close}
        />
      )}
      {sharing && (
        <ShareSheet kind="listing" id={listing.id} title={listing.title} onClose={() => setSharing(false)} />
      )}
      {reporting && (
        <ReportSheet target={{ kind: "listing", targetId: listing.id }} onClose={() => setReporting(false)} />
      )}
    </>
  );
}
