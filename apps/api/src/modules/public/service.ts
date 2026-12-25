/**
 * Shared links for people who are not signed in (ADR 0073). All the rules live here:
 * - the owner said yes to public links (off until they do: documented consent);
 * - the owner's account is shown (not waiting for deletion), not suspended or banned, not deleted;
 * - the post is live and not in a private group; the listing is live and still active;
 * - a signed-in person who opens the public address keeps their block rules;
 * - only a small, safe shape: no comments, no followers, no groups, no bio, no phone, no email.
 * Every "no" is the same "not available" answer, so nobody can probe which accounts exist.
 */
import type {
  Car,
  Listing,
  Post,
  PublicCar,
  PublicListing,
  PublicPerson,
  PublicPost,
  PublicProfile,
} from "@revo/contracts";
import { carName } from "@revo/contracts";
import type { Env } from "../../env";
import { ApiError } from "../../lib/errors";
import * as repo from "./repository";

/** Posts a public profile shows. */
export const PROFILE_POSTS = 12;

/** The one answer for every case a visitor may not see, whatever the reason. */
export const notAvailable = () => ApiError.notFound("Not available");

/**
 * The person behind a link, if a visitor (or `viewer`, when signed in) may see their things.
 * With the owner's id known (posts, listings), the profile, suspension and block checks run at
 * the same time.
 */
async function visibleOwner(
  env: Env,
  ref: string,
  viewer: string | null,
  knownId?: string,
): Promise<PublicPerson | null> {
  const blockedWith = (id: string) =>
    viewer && viewer !== id ? repo.blockBetween(env, viewer, id) : Promise.resolve(false);
  if (knownId) {
    const [person, suspended, blocked] = await Promise.all([
      repo.personAllowingLinks(env, knownId),
      repo.isSuspended(env, knownId),
      blockedWith(knownId),
    ]);
    return person && !suspended && !blocked ? person : null;
  }
  const person = await repo.personAllowingLinks(env, ref);
  if (!person) return null;
  const [suspended, blocked] = await Promise.all([repo.isSuspended(env, person.id), blockedWith(person.id)]);
  return suspended || blocked ? null : person;
}

const toCar = (car: Car): PublicCar => ({ id: car.id, title: carName(car), photoUrl: car.photoUrl });

/** Only these fields: nothing about the person asking, no shared card (it may be someone else's). */
const toPost = (post: Post, author: PublicPerson): PublicPost => ({
  id: post.id,
  kind: post.kind,
  author,
  body: post.body,
  photoUrls: post.photoUrls,
  car: post.car && { title: post.car.title, photoUrl: post.car.photoUrl },
  likeCount: post.likeCount,
  commentCount: post.commentCount,
  createdAt: post.createdAt,
});

const toListing = (listing: Listing, seller: PublicPerson): PublicListing => ({
  id: listing.id,
  category: listing.category,
  kind: listing.kind,
  title: listing.title,
  price: listing.price,
  currency: listing.currency,
  rentPeriod: listing.rentPeriod,
  city: listing.city,
  description: listing.description,
  photoUrls: listing.photoUrls,
  car: listing.car && toCar(listing.car),
  seller,
  createdAt: listing.createdAt,
});

export async function publicPost(env: Env, id: string, viewer: string | null): Promise<PublicPost> {
  const post = await repo.visitorPost(env, id);
  if (!post) throw notAvailable();
  const author = await visibleOwner(env, post.author.id, viewer, post.author.id);
  if (!author) throw notAvailable();
  return toPost(post, author);
}

export async function publicListing(env: Env, id: string, viewer: string | null): Promise<PublicListing> {
  const listing = await repo.visitorListing(env, id);
  if (!listing) throw notAvailable();
  const seller = await visibleOwner(env, listing.seller.id, viewer, listing.seller.id);
  if (!seller) throw notAvailable();
  return toListing(listing, seller);
}

/** Name, cars and newest posts outside groups. Nothing else of the profile. */
export async function publicProfile(env: Env, ref: string, viewer: string | null): Promise<PublicProfile> {
  const person = await visibleOwner(env, ref, viewer);
  if (!person) throw notAvailable();
  const [cars, posts] = await Promise.all([
    repo.ownerCars(env, person.id),
    repo.visitorPosts(env, person.id, PROFILE_POSTS),
  ]);
  return { person, cars: cars.map(toCar), posts: posts.map((post) => toPost(post, person)) };
}

// ---------------------------------------------------------------- link previews

export interface Preview {
  title: string;
  description: string;
  /** A path on this site ("/api/v1/photos/…") or null for the app's own picture. */
  image: string | null;
}

/** Link previews show at most this much text. */
const DESCRIPTION_LENGTH = 180;

/** One line, trimmed to a short length at a word, with "…" when cut. */
export function shortText(text: string, length = DESCRIPTION_LENGTH): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= length) return flat;
  const cut = flat.slice(0, length);
  const space = cut.lastIndexOf(" ");
  return `${(space > length / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

const priceText = (listing: PublicListing) => `${listing.price.toLocaleString("en-US")} ${listing.currency}`;

/**
 * What WhatsApp, X and others show for a link, by the same rules as the pages. Null when the
 * visitor may not see it: the caller then shows only the generic "Revo" preview.
 */
export async function previewOf(
  env: Env,
  kind: "post" | "listing" | "person",
  id: string,
): Promise<Preview | null> {
  try {
    if (kind === "post") {
      const post = await publicPost(env, id, null);
      return {
        title: `${post.author.displayName} on Revo`,
        description: shortText(post.body || (post.car ? post.car.title : "")),
        image: post.photoUrls[0] ?? post.car?.photoUrl ?? null,
      };
    }
    if (kind === "listing") {
      const listing = await publicListing(env, id, null);
      const line = [priceText(listing), listing.city, listing.description ?? ""].filter(Boolean).join(" · ");
      return { title: listing.title, description: shortText(line), image: listing.photoUrls[0] ?? null };
    }
    const profile = await publicProfile(env, id, null);
    const cars = profile.cars.map((car) => car.title).join(", ");
    return {
      title: `${profile.person.displayName} (@${profile.person.username}) on Revo`,
      description: shortText(cars ? `Cars: ${cars}` : "Cars and posts on Revo"),
      image: profile.cars.find((car) => car.photoUrl)?.photoUrl ?? null,
    };
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}
