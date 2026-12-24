import { ShareSheet } from "../components/ShareSheet";
import { MoreMenu } from "../components/MoreMenu";
import { ReportSheet } from "../components/ReportSheet";
import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { MAX_LISTING_PHOTOS, type Listing } from "@revo/contracts";
import {
  removeListingPhoto,
  uploadListingPhoto,
  useCloseListing,
  useListing,
  useMessageSeller,
} from "../api/market";
import { useSavedListings, useToggleSaveListing } from "../api/market";
import { useSession } from "../api/session";
import { Gallery } from "../components/Gallery";
import { Icon } from "../components/Icon";
import { coverOf, listingBadge, usePrice } from "../components/ListingCard";
import { useI18n } from "../i18n";
import type { MessageKey } from "../i18n/en";
import { prepareForUpload } from "../lib/image";
import { requestErrors } from "./form-errors";
import { SIZES, photoSources } from "../lib/photos";
import { Avatar } from "../components/Avatar";

export function ListingPage() {
  const { t } = useI18n();
  const { id = "" } = useParams();
  const listing = useListing(id);
  const { data: user } = useSession();
  const [reporting, setReporting] = useState(false);

  return (
    <>
      <header className="topbar">
        <Link to="/market" className="topbar__back">
          {t("app.back")}
        </Link>
        {listing.data && user && listing.data.seller.id !== user.id ? (
          <MoreMenu
            label={t("profile.more")}
            items={[{ label: t("report.report"), danger: true, onSelect: () => setReporting(true) }]}
          />
        ) : (
          <span aria-hidden="true" />
        )}
      </header>
      {reporting && (
        <ReportSheet target={{ kind: "listing", targetId: id }} onClose={() => setReporting(false)} />
      )}
      {listing.isPending && <div className="skeleton gallery" aria-busy="true" />}
      {listing.isError && (
        <div className="page__body">
          <p className="notice">{t("market.notFound")}</p>
        </div>
      )}
      {listing.data && <ListingDetails listing={listing.data} isMine={listing.data.seller.id === user?.id} />}
    </>
  );
}

function ListingDetails({ listing, isMine }: { listing: Listing; isMine: boolean }) {
  const { t } = useI18n();
  const [sharing, setSharing] = useState(false);
  const price = usePrice();
  const photos = listing.photoUrls.length > 0 ? listing.photoUrls : [coverOf(listing)].filter(Boolean);

  const facts: [MessageKey, string][] = [["market.city", listing.city]];
  if (listing.part) {
    facts.push(["market.type", t(`part.${listing.part.type}` as MessageKey)]);
    facts.push(["market.condition", t(listing.part.condition === "new" ? "market.new" : "market.used")]);
    const fits = [listing.part.fitsMake, listing.part.fitsModel].filter(Boolean).join(" ");
    if (fits) facts.push(["market.fits", fits]);
  }
  const sellerLink = `/people/${listing.seller.id}`;

  return (
    <div className="listing-layout">
      <Gallery priority urls={photos as string[]} fallback={listing.category === "part" ? "part" : "car"} />
      <section className="page__body">
        <div className="stack stack--tight">
          <span
            className={`badge badge--inline badge--${listing.category === "part" ? "part" : listing.kind}`}
          >
            {listing.status === "closed" ? t("market.closedBadge") : t(listingBadge(listing))}
          </span>
          <h1 className="car-page__title" dir="auto">
            {listing.title}
          </h1>
          <p className="listing-price">{price(listing)}</p>
          <button
            type="button"
            className="button button--soft button--small listing-share"
            onClick={() => setSharing(true)}
          >
            <Icon name="send" size={18} />
            {t("share.title")}
          </button>
          {!isMine && <SaveListingButton listing={listing} />}
          {sharing && (
            <ShareSheet
              kind="listing"
              id={listing.id}
              title={listing.title}
              onClose={() => setSharing(false)}
            />
          )}
        </div>

        <dl className="facts">
          {facts.map(([label, value]) => (
            <div key={label}>
              <dt>{t(label)}</dt>
              <dd dir="auto">{value}</dd>
            </div>
          ))}
        </dl>

        <Link to={sellerLink} className="me-link">
          <Avatar id={listing.seller.id} name={listing.seller.name} size="small" />
          <span dir="auto">
            {t("market.seller")}: {listing.seller.name}
          </span>
          <span aria-hidden="true">›</span>
        </Link>

        {listing.description && (
          <p className="listing-description" dir="auto">
            {listing.description}
          </p>
        )}

        {isMine ? (
          <OwnerTools listing={listing} />
        ) : (
          listing.status === "active" && <Contact listing={listing} />
        )}
      </section>
    </div>
  );
}

function Contact({ listing }: { listing: Listing }) {
  const { t, error } = useI18n();
  const navigate = useNavigate();
  const send = useMessageSeller(listing.id);
  const [body, setBody] = useState(t("market.messagePlaceholder"));
  const [problem, setProblem] = useState<string | null>(null);
  const digits = listing.phone?.replace(/^\+/, "");

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!body.trim()) return setProblem("message.required");
    try {
      const conversation = await send.mutateAsync(body.trim());
      navigate(`/inbox/${conversation.id}`);
    } catch (failure) {
      const errors = requestErrors(failure);
      setProblem(Object.values(errors)[0] ?? "generic");
    }
  }

  // "Message seller" from a long press opens the listing here (ADR 0041).
  useEffect(() => {
    if (location.hash !== "#contact") return;
    const form = document.getElementById("contact");
    form?.scrollIntoView({ block: "center" });
    form?.querySelector("textarea")?.focus({ preventScroll: true });
  }, []);

  return (
    <div className="stack">
      <form id="contact" className="panel stack" onSubmit={onSubmit}>
        <label className="field__label" htmlFor="first-message">
          {t("market.message")}
        </label>
        <textarea
          id="first-message"
          className="field__input field__input--area"
          dir="auto"
          rows={3}
          maxLength={1000}
          value={body}
          onChange={(event) => setBody(event.target.value)}
        />
        {problem && (
          <p className="field__error" role="alert">
            {error(problem)}
          </p>
        )}
        <button className="button button--primary button--block" disabled={send.isPending}>
          <Icon name="inbox" size={20} />
          {send.isPending ? t("market.sending") : t("market.send")}
        </button>
      </form>
      {listing.phone && (
        <div className="row row--split">
          <a className="button" href={`tel:${listing.phone}`}>
            <Icon name="phone" size={20} />
            {t("market.call")}
          </a>
          {listing.whatsapp && (
            <a
              className="button button--whatsapp"
              href={`https://wa.me/${digits}?text=${encodeURIComponent(`${listing.title} — Revo`)}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              <Icon name="chat" size={20} />
              {t("market.whatsapp")}
            </a>
          )}
        </div>
      )}
      <p className="safety">{t("market.safety")}</p>
    </div>
  );
}

function OwnerTools({ listing }: { listing: Listing }) {
  const { t, error } = useI18n();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [search] = useSearchParams();
  const close = useCloseListing(listing.id);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(
    search.get("photos") === "failed" ? "photosFailed" : null,
  );
  const [confirming, setConfirming] = useState(false);
  const room = MAX_LISTING_PHOTOS - listing.photoUrls.length;
  const save = (updated: Listing) => queryClient.setQueryData(["market", "listing", listing.id], updated);

  async function onPhotos(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []).slice(0, room);
    event.target.value = "";
    setBusy(true);
    setProblem(null);
    try {
      for (const file of files) save(await uploadListingPhoto(listing.id, await prepareForUpload(file)));
    } catch (failure) {
      setProblem(Object.values(requestErrors(failure))[0] ?? "generic");
    } finally {
      setBusy(false);
    }
  }

  if (listing.status === "closed") return <p className="notice">{t("market.closedBadge")}</p>;

  return (
    <div className="stack">
      <p className="notice notice--quiet">{t("market.yours")}</p>
      {problem && (
        <p className="notice" role="alert">
          {problem === "photosFailed" ? t("newListing.photosFailed") : error(problem)}
        </p>
      )}
      {listing.photoUrls.length > 0 && (
        <ul className="thumbs">
          {listing.photoUrls.map((url) => (
            <li key={url}>
              <img {...photoSources(url, SIZES.thumb)} alt="" />
              <button
                type="button"
                aria-label={t("market.removePhoto")}
                onClick={async () => save(await removeListingPhoto(listing.id, url))}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      {room > 0 && (
        <label className="button button--block">
          {busy
            ? t("me.saving")
            : `${t("market.addPhotos")} (${listing.photoUrls.length}/${MAX_LISTING_PHOTOS})`}
          <input
            type="file"
            accept="image/*"
            multiple
            className="visually-hidden"
            onChange={onPhotos}
            disabled={busy}
          />
        </label>
      )}
      {!confirming ? (
        <button className="button button--quiet" type="button" onClick={() => setConfirming(true)}>
          {t("market.close")}
        </button>
      ) : (
        <div className="panel">
          <p>{t("market.closeConfirm")}</p>
          <div className="row">
            <button
              className="button button--danger"
              type="button"
              disabled={close.isPending}
              onClick={() =>
                close.mutate(undefined, { onSuccess: () => navigate("/market", { replace: true }) })
              }
            >
              {t("market.closeYes")}
            </button>
            <button className="button" type="button" onClick={() => setConfirming(false)}>
              {t("app.cancel")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function SaveListingButton({ listing }: { listing: Listing }) {
  const { t } = useI18n();
  const saved = useSavedListings().data?.some((l) => l.id === listing.id) ?? false;
  const toggle = useToggleSaveListing();
  return (
    <button
      type="button"
      className={`button button--soft button--small listing-share${saved ? " is-saved" : ""}`}
      aria-pressed={saved}
      onClick={() => toggle.mutate({ listing, saved })}
    >
      <Icon name="bookmark" size={18} />
      {t(saved ? "saved.unsave" : "saved.save")}
    </button>
  );
}
