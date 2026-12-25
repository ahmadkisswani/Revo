import { avatarUrls } from "../people/service";
import { MAX_LISTING_PHOTOS } from "@revo/contracts";
import type { SearchDoc } from "@revo/search";
import { blockedBetween, blockedSet } from "../people/service";
import { searchChanged } from "../search/events";
import type {
  Conversation,
  Listing,
  ListingInput,
  ListingCategory,
  ListingKind,
  ListingPage,
  PartType,
  Message,
  UpdateListingInput,
} from "@revo/contracts";
import type { Caller, Env } from "../../env";
import { newId } from "../../lib/crypto";
import { ApiError } from "../../lib/errors";
import { nowIso } from "../../lib/time";
import type { PhotoStore, PhotoType } from "../../lib/photos";
import { carsByIds } from "../garage/public";
import { sharedCache } from "../../lib/edge-cache";
import {
  type BrowseQuery,
  activeListingRows,
  activeListingRowsByIds,
  activeListingRowsOfSeller,
  activeSearchRow,
  activeSearchRowsAfter,
  appendListingPhoto,
  closeListingRow,
  conversationRow,
  conversationRowOf,
  conversationRowsOf,
  deleteListingPhoto,
  galleryRows,
  insertListing,
  listingRowsOfSeller,
  markConversationRead,
  messageRowsAfter,
  photoCountOfListing,
  saveBuyerMessage,
  saveListingFor,
  saveReply,
  savedActiveListingRows,
  shownListingRow,
  unsaveListingFor,
  updateListingRow,
  type ConversationRow,
  type ListingRow,
  type SearchRow,
} from "./repository";

const PAGE_SIZE = 20;

const photoUrl = (photoId: string) => `/api/v1/photos/${photoId}`;

async function galleries(env: Env, listingIds: string[]): Promise<Map<string, string[]>> {
  const map = new Map<string, string[]>();
  if (listingIds.length === 0) return map;
  for (const row of await galleryRows(env, listingIds))
    map.set(row.listing_id, [...(map.get(row.listing_id) ?? []), photoUrl(row.photo_id)]);
  return map;
}

/**
 * Turns rows into listings: car listings are joined with the car as it is now (an active car
 * listing whose car was removed is hidden), and every listing gets its gallery in one query.
 */
async function toListings(env: Env, rows: ListingRow[], me: string | null): Promise<Listing[]> {
  const carIds = rows.flatMap((row) => (row.car_id ? [row.car_id] : []));
  const [cars, photos] = await Promise.all([
    carsByIds(env, carIds),
    galleries(
      env,
      rows.map((row) => row.id),
    ),
  ]);
  return rows.flatMap((row): Listing[] => {
    const car = row.car_id ? (cars.get(row.car_id) ?? null) : null;
    if (row.category === "car" && !car && row.status === "active") return [];
    return [
      {
        id: row.id,
        category: row.category,
        kind: row.kind,
        title: row.title,
        price: row.price,
        currency: row.currency,
        rentPeriod: row.rent_period,
        city: row.city,
        description: row.description,
        phone: row.phone,
        whatsapp: row.whatsapp === 1,
        status: row.status,
        seller: { id: row.seller_id, name: row.seller_name },
        car,
        part:
          row.category === "part" && row.part_type && row.part_condition
            ? {
                type: row.part_type,
                condition: row.part_condition,
                fitsMake: row.make,
                fitsModel: row.model,
              }
            : null,
        photoUrls: photos.get(row.id) ?? [],
        createdAt: row.created_at,
        mine: row.seller_id === me,
      },
    ];
  });
}

const encodeCursor = (row: Pick<ListingRow, "created_at" | "id">) => btoa(`${row.created_at}|${row.id}`);

function decodeCursor(cursor: string | undefined): { createdAt: string; id: string } | null {
  if (!cursor) return null;
  try {
    const [createdAt, id] = atob(cursor).split("|");
    return createdAt && id ? { createdAt, id } : null;
  } catch {
    return null;
  }
}

async function findListingRow(env: Env, id: string): Promise<ListingRow> {
  const row = await shownListingRow(env, id);
  if (!row) throw ApiError.notFound("No such listing");
  return row;
}

async function findOwnListing(env: Env, id: string, sellerId: string) {
  const row = await findListingRow(env, id);
  if (row.seller_id !== sellerId) throw ApiError.notFound("No such listing");
  return row;
}

export async function createListing(env: Env, caller: Caller, input: ListingInput): Promise<Listing> {
  const now = nowIso();
  const base = {
    id: newId(),
    seller_id: caller.accountId,
    seller_name: caller.displayName,
    price: input.price,
    currency: input.currency,
    city: input.city,
    description: input.description ?? null,
    phone: input.phone ?? null,
    whatsapp: input.phone && input.whatsapp ? 1 : 0,
    status: "active" as const,
    created_at: now,
  };
  let row: ListingRow;
  if (input.category === "car") {
    const car = (await carsByIds(env, [input.carId])).get(input.carId);
    if (!car || car.ownerId !== caller.accountId) {
      throw ApiError.validation({ carId: "listing.car.notYours" });
    }
    row = {
      ...base,
      category: "car",
      car_id: car.id,
      title: `${car.year} ${car.make} ${car.model}`,
      make: car.make,
      model: car.model,
      year: car.year,
      part_type: null,
      part_condition: null,
      kind: input.kind,
      rent_period: input.kind === "rent" ? (input.rentPeriod ?? null) : null,
    };
  } else {
    row = {
      ...base,
      category: "part",
      car_id: null,
      title: input.title,
      make: input.fitsMake ?? null,
      model: input.fitsModel ?? null,
      year: null,
      part_type: input.partType,
      part_condition: input.condition,
      kind: "sale",
      rent_period: null,
    };
  }
  try {
    await insertListing(env, row, now, searchChanged("listing", row.id));
  } catch (error) {
    if (String(error).includes("UNIQUE")) {
      throw ApiError.conflict("This car is already on the market", { carId: "listing.car.alreadyListed" });
    }
    throw error;
  }
  return (await toListings(env, [row], caller.accountId))[0]!;
}

export async function browseListings(
  env: Env,
  filters: {
    category?: ListingCategory;
    kind?: ListingKind;
    make?: string;
    partType?: PartType;
    q?: string;
    cursor?: string;
  },
): Promise<ListingPage> {
  const query: BrowseQuery = {
    kind: filters.kind,
    category: filters.category,
    partType: filters.partType,
    make: filters.make?.trim(),
    after: decodeCursor(filters.cursor),
    limit: PAGE_SIZE + 1,
  };
  if (filters.q) {
    // The search index finds matching listings fast (no scan of every title). If it has none
    // yet (a listing made seconds ago) or can't answer, fall back to words in the title.
    const hits = await env.SEARCH.search(filters.q, "listing").catch(() => []);
    const ids = hits.slice(0, 100).map((hit) => hit.id);
    if (ids.length > 0) query.ids = ids;
    // Words in the title, e.g. "rims 18".
    else query.titleWords = filters.q.trim().split(/\s+/).slice(0, 5);
  }
  const results = await activeListingRows(env, query);

  const page = results.slice(0, PAGE_SIZE);
  const last = page.at(-1);
  return {
    items: await toListings(env, page, null),
    nextCursor: results.length > PAGE_SIZE && last ? encodeCursor(last) : null,
  };
}

/** One listing; `me` (the person asking) sets `mine`. */
export async function getListing(env: Env, id: string, me: string | null = null): Promise<Listing> {
  const [listing] = await toListings(env, [await findListingRow(env, id)], me);
  if (!listing) throw ApiError.notFound("No such listing");
  return listing;
}

/**
 * What a person has on the market now (their profile page). With a block between `me` and the
 * seller (either way) there is nothing, as for someone who doesn't exist (ADR 0063).
 */
export async function activeListingsBy(env: Env, sellerId: string, me: string): Promise<Listing[]> {
  if (me !== sellerId && (await blockedBetween(env, me, sellerId))) return [];
  return toListings(env, await activeListingRowsOfSeller(env, sellerId), me);
}

export async function myListings(env: Env, sellerId: string): Promise<Listing[]> {
  return toListings(env, await listingRowsOfSeller(env, sellerId), sellerId);
}

export async function updateListing(env: Env, sellerId: string, id: string, input: UpdateListingInput) {
  const row = await findOwnListing(env, id, sellerId);
  if (row.status !== "active")
    throw ApiError.conflict("This listing is closed", { listing: "listing.closed" });
  await updateListingRow(
    env,
    id,
    {
      price: input.price ?? null,
      city: input.city ?? null,
      description: input.description ?? null,
      phone: input.phone ?? null,
      whatsapp: input.whatsapp === undefined ? null : input.whatsapp ? 1 : 0,
      at: nowIso(),
    },
    searchChanged("listing", id),
  );
  return getListing(env, id, sellerId);
}

export async function closeListing(env: Env, sellerId: string, id: string) {
  await findOwnListing(env, id, sellerId);
  await closeListingRow(env, id, nowIso(), searchChanged("listing", id));
}

/** An admin takes a reported listing down (ADR 0031). */
export async function adminCloseListing(env: Env, id: string) {
  await closeListingRow(env, id, nowIso(), searchChanged("listing", id));
}

// ---------------------------------------------------------------- conversations

function toConversation(row: ConversationRow, me: string): Conversation {
  const iAmBuyer = row.buyer_id === me;
  const myLastRead = iAmBuyer ? row.buyer_last_read_at : row.seller_last_read_at;
  return {
    id: row.id,
    listingId: row.listing_id,
    listingTitle: row.listing_title,
    with: iAmBuyer
      ? { id: row.seller_id, name: row.seller_name }
      : { id: row.buyer_id, name: row.buyer_name },
    myRole: iAmBuyer ? "buyer" : "seller",
    lastMessage: { body: row.last_message_body, fromMe: row.last_sender_id === me, at: row.last_message_at },
    unread: row.last_sender_id !== me && (!myLastRead || myLastRead < row.last_message_at),
  };
}

async function findParticipantConversation(env: Env, id: string, me: string): Promise<ConversationRow> {
  const row = await conversationRow(env, id);
  // Not a participant looks the same as not existing.
  if (!row || (row.buyer_id !== me && row.seller_id !== me)) throw ApiError.notFound("No such conversation");
  return row;
}

/**
 * A buyer's message to a seller: starts the conversation the first time, continues it after.
 * The listing is read with `listingFor` first: blocked either way (ADR 0018, 0063) it looks like
 * it doesn't exist (404), before "closed" or "your own" could tell of a block.
 */
export async function messageSeller(env: Env, caller: Caller, listingId: string, body: string) {
  const listing = await listingFor(env, caller.accountId, listingId);
  if (listing.status !== "active")
    throw ApiError.conflict("This listing is closed", { listing: "listing.closed" });
  if (listing.seller.id === caller.accountId) {
    throw ApiError.conflict("This is your own listing", { listing: "listing.ownListing" });
  }
  await saveBuyerMessage(env, {
    listingId,
    buyer: { id: caller.accountId, name: caller.displayName },
    seller: listing.seller,
    body,
    at: nowIso(),
    conversationId: newId(),
    messageId: newId(),
  });
  const row = await conversationRowOf(env, listingId, caller.accountId);
  return toConversation(row!, caller.accountId);
}

export async function reply(
  env: Env,
  caller: Caller,
  conversationId: string,
  body: string,
): Promise<{ message: Message; recipientId: string }> {
  const row = await findParticipantConversation(env, conversationId, caller.accountId);
  const other = row.buyer_id === caller.accountId ? row.seller_id : row.buyer_id;
  if (await blockedBetween(env, caller.accountId, other)) throw ApiError.blocked();
  const readColumn = row.buyer_id === caller.accountId ? "buyer_last_read_at" : "seller_last_read_at";
  const message: Message = { id: newId(), fromMe: true, body, createdAt: nowIso() };
  await saveReply(env, {
    conversationId,
    messageId: message.id,
    senderId: caller.accountId,
    body,
    at: message.createdAt,
    readColumn,
  });
  return { message, recipientId: row.buyer_id === caller.accountId ? row.seller_id : row.buyer_id };
}

export async function listConversations(env: Env, me: string): Promise<Conversation[]> {
  // Two indexed queries instead of one OR, then merged by time.
  const { asBuyer, asSeller } = await conversationRowsOf(env, me);
  const list = [...asBuyer, ...asSeller]
    .sort((a, b) => b.last_message_at.localeCompare(a.last_message_at))
    .slice(0, 50)
    .map((row) => toConversation(row, me));
  const avatars = await avatarUrls(
    env,
    list.map((c) => c.with.id),
  );
  return list.map((c) => ({ ...c, with: { ...c.with, avatarUrl: avatars.get(c.with.id) ?? null } }));
}

/** Messages oldest first; `after` returns only newer ones (for polling). Reading marks them read. */
export async function readMessages(env: Env, caller: Caller, conversationId: string, after?: string) {
  const row = await findParticipantConversation(env, conversationId, caller.accountId);
  const results = await messageRowsAfter(env, conversationId, after ?? "");
  const readColumn = row.buyer_id === caller.accountId ? "buyer_last_read_at" : "seller_last_read_at";
  await markConversationRead(env, conversationId, readColumn, nowIso());

  return {
    conversation: toConversation(row, caller.accountId),
    messages: results.map((m): Message => ({
      id: m.id,
      fromMe: m.sender_id === caller.accountId,
      body: m.body,
      createdAt: m.created_at,
    })),
  };
}

export async function unreadCount(env: Env, me: string): Promise<number> {
  return (await listConversations(env, me)).filter((conversation) => conversation.unread).length;
}

// ---------------------------------------------------------------- gallery

export async function addListingPhoto(
  env: Env,
  photos: PhotoStore,
  sellerId: string,
  listingId: string,
  photo: { bytes: ArrayBuffer; type: PhotoType },
): Promise<Listing> {
  const row = await findOwnListing(env, listingId, sellerId);
  if (row.status !== "active")
    throw ApiError.conflict("This listing is closed", { listing: "listing.closed" });
  if ((await photoCountOfListing(env, listingId)) >= MAX_LISTING_PHOTOS)
    throw ApiError.validation({ photo: "listing.photos.full" });
  const photoId = await photos.put(photo.bytes, photo.type);
  // The count check above keeps the gallery at 8.
  await appendListingPhoto(env, listingId, photoId, nowIso());
  return getListing(env, listingId, sellerId);
}

export async function removeListingPhoto(
  env: Env,
  photos: PhotoStore,
  sellerId: string,
  listingId: string,
  photoId: string,
): Promise<Listing> {
  await findOwnListing(env, listingId, sellerId);
  if (!(await deleteListingPhoto(env, listingId, photoId))) throw ApiError.notFound("No such photo");
  await photos.delete(photoId);
  return getListing(env, listingId, sellerId);
}

// ---------------------------------------------------------------- search (ADR 0017)

/**
 * Active listings by id for search results, in the given order. With `me`, listings of sellers
 * with a block with `me` (either way) are left out (ADR 0063).
 */
export async function listingsByIds(env: Env, ids: string[], me: string | null = null): Promise<Listing[]> {
  if (ids.length === 0) return [];
  const [results, blocked] = await Promise.all([
    activeListingRowsByIds(env, ids),
    me ? blockedSet(env, me) : new Set<string>(),
  ]);
  const byId = new Map(results.map((row) => [row.id, row]));
  return toListings(
    env,
    ids.flatMap((id) => byId.get(id) ?? []).filter((row) => !blocked.has(row.seller_id)),
    me,
  );
}

const toSearchDoc = (row: SearchRow): SearchDoc => ({
  kind: "listing",
  id: row.id,
  text: [row.title, row.make, row.model, row.year, row.part_type, row.city, row.description]
    .filter((value) => value !== null && value !== "")
    .join("\n"),
  boost: 0,
  createdAt: row.created_at,
});

/** What search keeps for one listing, or null once it is closed. */
export async function listingSearchDoc(env: Env, id: string): Promise<SearchDoc | null> {
  const row = await activeSearchRow(env, id);
  return row ? toSearchDoc(row) : null;
}

export async function listingSearchDocs(env: Env, after: string | null, limit: number) {
  const results = await activeSearchRowsAfter(env, after, limit);
  const last = results.at(-1);
  return { docs: results.map(toSearchDoc), cursor: last ? `${last.created_at}|${last.id}` : after };
}

// ---------------------------------------------------------------- saved (bookmarks)

/**
 * Save or unsave a listing that exists and is shown to me. Private to me. With a block between
 * me and the seller (either way) it is 404, as on the listing page (ADR 0063).
 */
export async function setListingSaved(env: Env, me: string, id: string, saved: boolean) {
  await listingFor(env, me, id);
  const at = nowIso();
  await (saved ? saveListingFor(env, me, id, at) : unsaveListingFor(env, me, id));
  return { savedByMe: saved };
}

/**
 * My saved listings that are still for sale, newest saved first. A listing whose seller has a
 * block with me (either way) is left out, as its page is 404; unblocking brings it back.
 */
export async function savedListings(env: Env, me: string): Promise<Listing[]> {
  const [results, blocked] = await Promise.all([savedActiveListingRows(env, me), blockedSet(env, me)]);
  return toListings(
    env,
    results.filter((row) => !blocked.has(row.seller_id)),
    me,
  );
}

// ---------------------------------------------------------------- what each person sees

type Wait = (work: Promise<unknown>) => void;
type BrowseFilters = Parameters<typeof browseListings>[1];

/**
 * The market list for one person. The list is the same for everyone, so busy pages are kept for
 * 30 seconds; `version` is the app's "I just changed a listing" marker and skips copies made
 * before that. People blocked either way are then taken out for this person.
 */
export async function browseListingsFor(
  env: Env,
  me: string,
  filters: BrowseFilters,
  version: string | undefined,
  wait: Wait,
): Promise<ListingPage> {
  const key = `market/v1/browse?${new URLSearchParams(
    Object.entries({ ...filters, v: version }).filter((entry): entry is [string, string] => !!entry[1]),
  )}`;
  const [page, blocked] = await Promise.all([
    sharedCache(env, key, 30, () => browseListings(env, filters), wait),
    blockedSet(env, me),
  ]);
  // The cached copy is the same for everyone; "mine" is set here for this person (ADR 0054).
  const items = page.items
    .filter((item) => !blocked.has(item.seller.id))
    .map((item) => ({ ...item, mine: item.seller.id === me }));
  return { ...page, items };
}

/** One listing as I see it: blocked either way, it looks like it doesn't exist. */
export async function listingFor(env: Env, me: string, id: string): Promise<Listing> {
  const listing = await getListing(env, id, me);
  if (await blockedBetween(env, me, listing.seller.id)) throw ApiError.notFound("No such listing");
  return listing;
}

/** Every text of a new listing that others will read (for the word checks). */
export function listingTexts(input: ListingInput): (string | undefined)[] {
  return input.category === "part"
    ? [input.title, input.city, input.description, input.fitsMake, input.fitsModel]
    : [input.city, input.description];
}
