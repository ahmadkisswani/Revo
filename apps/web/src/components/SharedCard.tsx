import { Link } from "react-router";
import { useListing } from "../api/market";
import { usePost } from "../api/posts";
import { useI18n } from "../i18n";
import { coverOf, usePrice } from "./ListingCard";

/**
 * A shared post or Market listing inside a chat (ADR 0040). It loads what the reader is allowed to
 * see; if the post was deleted, is private to a group, or the author blocked them, it says so.
 */
export function SharedCard({ kind, id }: { kind: "post" | "listing"; id: string }) {
  return kind === "post" ? <SharedPost id={id} /> : <SharedListing id={id} />;
}

function Gone() {
  const { t } = useI18n();
  return <p className="shared shared--gone">{t("share.gone")}</p>;
}

function SharedPost({ id }: { id: string }) {
  const post = usePost(id);
  if (post.isPending) return <div className="shared skeleton" aria-busy="true" />;
  if (!post.data) return <Gone />;
  const p = post.data;
  const photo = p.photoUrls[0] ?? p.car?.photoUrl ?? null;
  return (
    <Link to={`/posts/${id}`} className="shared">
      <span className="shared__by" dir="auto">
        {p.author.name}
      </span>
      {photo && <img className="shared__photo" src={photo} alt="" loading="lazy" decoding="async" />}
      {(p.body || p.car) && (
        <span className="shared__text" dir="auto">
          {p.body ?? p.car?.title}
        </span>
      )}
    </Link>
  );
}

function SharedListing({ id }: { id: string }) {
  const listing = useListing(id);
  const price = usePrice();
  if (listing.isPending) return <div className="shared skeleton" aria-busy="true" />;
  if (!listing.data) return <Gone />;
  const l = listing.data;
  const photo = coverOf(l);
  return (
    <Link to={`/market/${id}`} className="shared">
      {photo && <img className="shared__photo" src={photo} alt="" loading="lazy" decoding="async" />}
      <strong className="shared__price">{price(l)}</strong>
      <span className="shared__text" dir="auto">
        {l.title}
      </span>
      <span className="shared__by" dir="auto">
        {l.city}
      </span>
    </Link>
  );
}
