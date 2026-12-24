import { avatarUrls } from "../people/service";
import { MAX_LISTING_PHOTOS } from "@revo/contracts";
import { outboxInsert } from "../../lib/outbox";
import type { SearchDoc } from "@revo/search";
import { blockedBetween } from "../people/service";
import { searchChanged } from "../search/events";
import type {
  Conversation,
  Listing,
  ListingInput,
  ListingCategory,
  ListingKind,
  ListingPage,
  PartCondition,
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

interface ListingRow {
  id: string;
  category: ListingCategory;
  car_id: string | null;
  seller_id: string;
  seller_name: string;
  title: string;
  make: string | null;
  model: string | null;
  year: number | null;
  part_type: PartType | null;
  part_condition: PartCondition | null;
  kind: ListingKind;
  price: number;
  currency: Listing["currency"];
  rent_period: Listing["rentPeriod"];
  city: string;
  description: string | null;
  phone: string | null;
  whatsapp: number;
  status: Listing["status"];
  created_at: string;
}

interface ConversationRow {
  id: string;
  listing_id: string;
  buyer_id: string;
  buyer_name: string;
  seller_id: string;
  seller_name: string;
  last_message_at: string;
  last_message_body: string;
  last_sender_id: string;
  buyer_last_read_at: string | null;
  seller_last_read_at: string | null;
  listing_title: string;
}

const LISTING_COLUMNS =
  "id, category, car_id, seller_id, seller_name, title, make, model, year, part_type, part_condition, kind, price, currency, rent_period, city, description, phone, whatsapp, status, created_at";
const PAGE_SIZE = 20;

const photoUrl = (photoId: string) => `/api/v1/photos/${photoId}`;

async function galleries(env: Env, listingIds: string[]): Promise<Map<string, string[]>> {
  const map = new Map<string, string[]>();
  if (listingIds.length === 0) return map;
  const { results } = await env.MARKET_DB.prepare(
    `SELECT listing_id, photo_id FROM listing_photos WHERE listing_id IN (${listingIds.map(() => "?").join(",")})
      ORDER BY listing_id, position`,
  )
    .bind(...listingIds)
    .all<{ listing_id: string; photo_id: string }>();
  for (const row of results)
    map.set(row.listing_id, [...(map.get(row.listing_id) ?? []), photoUrl(row.photo_id)]);
  return map;
}

/**
 * Turns rows into listings: car listings are joined with the car as it is now (an active car
 * listing whose car was removed is hidden), and every listing gets its gallery in one query.
 */
async function toListings(env: Env, rows: ListingRow[]): Promise<Listing[]> {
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
  const row = await env.MARKET_DB.prepare(
    `SELECT ${LISTING_COLUMNS} FROM listings WHERE id = ? AND hidden_at IS NULL`,
  )
    .bind(id)
    .first<ListingRow>();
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
  const columns = LISTING_COLUMNS.split(", ");
  const db = env.MARKET_DB;
  try {
    await db.batch([
      db
        .prepare(
          `INSERT INTO listings (${LISTING_COLUMNS}, updated_at) VALUES (${columns.map(() => "?").join(", ")}, ?)`,
        )
        .bind(...columns.map((column) => row[column as keyof ListingRow]), now),
      outboxInsert(db, searchChanged("listing", row.id)),
    ]);
  } catch (error) {
    if (String(error).includes("UNIQUE")) {
      throw ApiError.conflict("This car is already on the market", { carId: "listing.car.alreadyListed" });
    }
    throw error;
  }
  return (await toListings(env, [row]))[0]!;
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
  const where = ["status = 'active'", "hidden_at IS NULL"];
  const params: (string | number)[] = [];
  if (filters.kind) {
    where.push("kind = ?");
    params.push(filters.kind);
  }
  if (filters.category) {
    where.push("category = ?");
    params.push(filters.category);
  }
  if (filters.partType) {
    where.push("part_type = ?");
    params.push(filters.partType);
  }
  if (filters.q) {
    // The search index finds matching listings fast (no scan of every title). If it has none
    // yet (a listing made seconds ago) or can't answer, fall back to words in the title.
    const hits = await env.SEARCH.search(filters.q, "listing").catch(() => []);
    const ids = hits.slice(0, 100).map((hit) => hit.id);
    if (ids.length > 0) {
      where.push(`id IN (${ids.map(() => "?").join(",")})`);
      params.push(...ids);
    } else {
      // Words in the title, e.g. "rims 18". Escaped so % and _ are literal.
      for (const word of filters.q.trim().split(/\s+/).slice(0, 5)) {
        where.push("title LIKE ? ESCAPE '\\'");
        params.push(`%${word.replace(/[\\%_]/g, (m) => `\\${m}`)}%`);
      }
    }
  }
  if (filters.make) {
    where.push("make = ? COLLATE NOCASE");
    params.push(filters.make.trim());
  }
  const after = decodeCursor(filters.cursor);
  if (after) {
    where.push("(created_at < ? OR (created_at = ? AND id < ?))");
    params.push(after.createdAt, after.createdAt, after.id);
  }
  const { results } = await env.MARKET_DB.prepare(
    `SELECT ${LISTING_COLUMNS} FROM listings WHERE ${where.join(" AND ")}
      ORDER BY created_at DESC, id DESC LIMIT ?`,
  )
    .bind(...params, PAGE_SIZE + 1)
    .all<ListingRow>();

  const page = results.slice(0, PAGE_SIZE);
  const last = page.at(-1);
  return {
    items: await toListings(env, page),
    nextCursor: results.length > PAGE_SIZE && last ? encodeCursor(last) : null,
  };
}

export async function getListing(env: Env, id: string): Promise<Listing> {
  const [listing] = await toListings(env, [await findListingRow(env, id)]);
  if (!listing) throw ApiError.notFound("No such listing");
  return listing;
}

/** What a person has on the market now (their profile page). */
export async function activeListingsBy(env: Env, sellerId: string): Promise<Listing[]> {
  const { results } = await env.MARKET_DB.prepare(
    `SELECT ${LISTING_COLUMNS} FROM listings WHERE seller_id = ? AND status = 'active' AND hidden_at IS NULL ORDER BY created_at DESC LIMIT 50`,
  )
    .bind(sellerId)
    .all<ListingRow>();
  return toListings(env, results);
}

export async function myListings(env: Env, sellerId: string): Promise<Listing[]> {
  const { results } = await env.MARKET_DB.prepare(
    `SELECT ${LISTING_COLUMNS} FROM listings WHERE seller_id = ? ORDER BY created_at DESC LIMIT 50`,
  )
    .bind(sellerId)
    .all<ListingRow>();
  return toListings(env, results);
}

export async function updateListing(env: Env, sellerId: string, id: string, input: UpdateListingInput) {
  const row = await findOwnListing(env, id, sellerId);
  if (row.status !== "active")
    throw ApiError.conflict("This listing is closed", { listing: "listing.closed" });
  const db = env.MARKET_DB;
  await db.batch([
    db
      .prepare(
        `UPDATE listings SET price = COALESCE(?, price), city = COALESCE(?, city),
                description = COALESCE(?, description), phone = COALESCE(?, phone),
                whatsapp = COALESCE(?, whatsapp), updated_at = ? WHERE id = ?`,
      )
      .bind(
        input.price ?? null,
        input.city ?? null,
        input.description ?? null,
        input.phone ?? null,
        input.whatsapp === undefined ? null : input.whatsapp ? 1 : 0,
        nowIso(),
        id,
      ),
    outboxInsert(db, searchChanged("listing", id)),
  ]);
  return getListing(env, id);
}

export async function closeListing(env: Env, sellerId: string, id: string) {
  await findOwnListing(env, id, sellerId);
  const now = nowIso();
  const db = env.MARKET_DB;
  await db.batch([
    db
      .prepare(
        "UPDATE listings SET status = 'closed', closed_at = ?, updated_at = ? WHERE id = ? AND status = 'active'",
      )
      .bind(now, now, id),
    outboxInsert(db, searchChanged("listing", id)),
  ]);
}

/** An admin takes a reported listing down (ADR 0031). */
export async function adminCloseListing(env: Env, id: string) {
  const now = nowIso();
  const db = env.MARKET_DB;
  await db.batch([
    db
      .prepare(
        "UPDATE listings SET status = 'closed', closed_at = ?, updated_at = ? WHERE id = ? AND status = 'active'",
      )
      .bind(now, now, id),
    outboxInsert(db, searchChanged("listing", id)),
  ]);
}

// ---------------------------------------------------------------- conversations

const CONVERSATION_SELECT = `
  SELECT c.id, c.listing_id, c.buyer_id, c.buyer_name, c.seller_id, c.seller_name, c.last_message_at,
         c.last_message_body, c.last_sender_id, c.buyer_last_read_at, c.seller_last_read_at,
         l.title AS listing_title
    FROM conversations c JOIN listings l ON l.id = c.listing_id`;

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
  const row = await env.MARKET_DB.prepare(`${CONVERSATION_SELECT} WHERE c.id = ?`)
    .bind(id)
    .first<ConversationRow>();
  // Not a participant looks the same as not existing.
  if (!row || (row.buyer_id !== me && row.seller_id !== me)) throw ApiError.notFound("No such conversation");
  return row;
}

/** A buyer's message to a seller: starts the conversation the first time, continues it after. */
export async function messageSeller(env: Env, caller: Caller, listingId: string, body: string) {
  const listing = await findListingRow(env, listingId);
  if (listing.status !== "active")
    throw ApiError.conflict("This listing is closed", { listing: "listing.closed" });
  if (listing.seller_id === caller.accountId) {
    throw ApiError.conflict("This is your own listing", { listing: "listing.ownListing" });
  }
  // Blocked either way: no messages (ADR 0018).
  if (await blockedBetween(env, caller.accountId, listing.seller_id)) throw ApiError.blocked();
  const now = nowIso();
  await env.MARKET_DB.batch([
    env.MARKET_DB.prepare(
      `INSERT INTO conversations (id, listing_id, buyer_id, buyer_name, seller_id, seller_name, created_at,
                                  last_message_at, last_message_body, last_sender_id, buyer_last_read_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (listing_id, buyer_id) DO UPDATE SET
         last_message_at = excluded.last_message_at, last_message_body = excluded.last_message_body,
         last_sender_id = excluded.last_sender_id, buyer_last_read_at = excluded.buyer_last_read_at`,
    ).bind(
      newId(),
      listingId,
      caller.accountId,
      caller.displayName,
      listing.seller_id,
      listing.seller_name,
      now,
      now,
      body,
      caller.accountId,
      now,
    ),
    env.MARKET_DB.prepare(
      `INSERT INTO messages (id, conversation_id, sender_id, body, created_at)
       VALUES (?, (SELECT id FROM conversations WHERE listing_id = ? AND buyer_id = ?), ?, ?, ?)`,
    ).bind(newId(), listingId, caller.accountId, caller.accountId, body, now),
  ]);
  const row = await env.MARKET_DB.prepare(`${CONVERSATION_SELECT} WHERE c.listing_id = ? AND c.buyer_id = ?`)
    .bind(listingId, caller.accountId)
    .first<ConversationRow>();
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
  await env.MARKET_DB.batch([
    env.MARKET_DB.prepare(
      "INSERT INTO messages (id, conversation_id, sender_id, body, created_at) VALUES (?, ?, ?, ?, ?)",
    ).bind(message.id, conversationId, caller.accountId, body, message.createdAt),
    env.MARKET_DB.prepare(
      `UPDATE conversations SET last_message_at = ?, last_message_body = ?, last_sender_id = ?, ${readColumn} = ?
        WHERE id = ?`,
    ).bind(message.createdAt, body, caller.accountId, message.createdAt, conversationId),
  ]);
  return { message, recipientId: row.buyer_id === caller.accountId ? row.seller_id : row.buyer_id };
}

export async function listConversations(env: Env, me: string): Promise<Conversation[]> {
  // Two indexed queries instead of one OR, then merged by time.
  const [asBuyer, asSeller] = await env.MARKET_DB.batch<ConversationRow>([
    env.MARKET_DB.prepare(
      `${CONVERSATION_SELECT} WHERE c.buyer_id = ? ORDER BY c.last_message_at DESC LIMIT 50`,
    ).bind(me),
    env.MARKET_DB.prepare(
      `${CONVERSATION_SELECT} WHERE c.seller_id = ? ORDER BY c.last_message_at DESC LIMIT 50`,
    ).bind(me),
  ]);
  const list = [...(asBuyer?.results ?? []), ...(asSeller?.results ?? [])]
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
  const { results } = await env.MARKET_DB.prepare(
    `SELECT id, sender_id, body, created_at FROM messages
      WHERE conversation_id = ? AND created_at > ?
      ORDER BY created_at, id LIMIT 200`,
  )
    .bind(conversationId, after ?? "")
    .all<{ id: string; sender_id: string; body: string; created_at: string }>();

  const readColumn = row.buyer_id === caller.accountId ? "buyer_last_read_at" : "seller_last_read_at";
  await env.MARKET_DB.prepare(`UPDATE conversations SET ${readColumn} = ? WHERE id = ?`)
    .bind(nowIso(), conversationId)
    .run();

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
  const count = await env.MARKET_DB.prepare("SELECT COUNT(*) AS n FROM listing_photos WHERE listing_id = ?")
    .bind(listingId)
    .first<{ n: number }>();
  if ((count?.n ?? 0) >= MAX_LISTING_PHOTOS) throw ApiError.validation({ photo: "listing.photos.full" });
  const photoId = await photos.put(photo.bytes, photo.type);
  // Position is computed in the same statement; the count check above keeps the gallery at 8.
  await env.MARKET_DB.prepare(
    `INSERT INTO listing_photos (listing_id, photo_id, position, created_at)
     VALUES (?, ?, (SELECT COALESCE(MAX(position), -1) + 1 FROM listing_photos WHERE listing_id = ?), ?)`,
  )
    .bind(listingId, photoId, listingId, nowIso())
    .run();
  return getListing(env, listingId);
}

export async function removeListingPhoto(
  env: Env,
  photos: PhotoStore,
  sellerId: string,
  listingId: string,
  photoId: string,
): Promise<Listing> {
  await findOwnListing(env, listingId, sellerId);
  const result = await env.MARKET_DB.prepare(
    "DELETE FROM listing_photos WHERE listing_id = ? AND photo_id = ?",
  )
    .bind(listingId, photoId)
    .run();
  if (result.meta.changes === 0) throw ApiError.notFound("No such photo");
  await photos.delete(photoId);
  return getListing(env, listingId);
}

// ---------------------------------------------------------------- search (ADR 0017)

/** Active listings by id for search results, in the given order. */
export async function listingsByIds(env: Env, ids: string[]): Promise<Listing[]> {
  if (ids.length === 0) return [];
  const { results } = await env.MARKET_DB.prepare(
    `SELECT ${LISTING_COLUMNS} FROM listings WHERE status = 'active' AND hidden_at IS NULL AND id IN (${ids.map(() => "?").join(",")})`,
  )
    .bind(...ids)
    .all<ListingRow>();
  const byId = new Map(results.map((row) => [row.id, row]));
  return toListings(
    env,
    ids.flatMap((id) => byId.get(id) ?? []),
  );
}

type SearchRow = Pick<
  ListingRow,
  "id" | "title" | "make" | "model" | "year" | "part_type" | "city" | "description" | "created_at"
>;
const SEARCH_COLUMNS = "id, title, make, model, year, part_type, city, description, created_at";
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
  const row = await env.MARKET_DB.prepare(
    `SELECT ${SEARCH_COLUMNS} FROM listings WHERE id = ? AND status = 'active' AND hidden_at IS NULL`,
  )
    .bind(id)
    .first<SearchRow>();
  return row ? toSearchDoc(row) : null;
}

export async function listingSearchDocs(env: Env, after: string | null, limit: number) {
  const { results } = await env.MARKET_DB.prepare(
    `SELECT ${SEARCH_COLUMNS} FROM listings WHERE status = 'active' AND hidden_at IS NULL AND (?1 IS NULL OR created_at || '|' || id > ?1)
      ORDER BY created_at, id LIMIT ?2`,
  )
    .bind(after, limit)
    .all<SearchRow>();
  const last = results.at(-1);
  return { docs: results.map(toSearchDoc), cursor: last ? `${last.created_at}|${last.id}` : after };
}

// ---------------------------------------------------------------- saved (bookmarks)

/** Save or unsave a listing that exists and is shown. Private to me. */
export async function setListingSaved(env: Env, me: string, id: string, saved: boolean) {
  await getListing(env, id);
  await (
    saved
      ? env.MARKET_DB.prepare(
          "INSERT INTO saved_listings (account_id, listing_id, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING",
        ).bind(me, id, nowIso())
      : env.MARKET_DB.prepare("DELETE FROM saved_listings WHERE account_id = ? AND listing_id = ?").bind(
          me,
          id,
        )
  ).run();
  return { savedByMe: saved };
}

/** My saved listings that are still for sale, newest saved first. */
export async function savedListings(env: Env, me: string): Promise<Listing[]> {
  const { results } = await env.MARKET_DB.prepare(
    `SELECT ${LISTING_COLUMNS.split(", ")
      .map((c) => `l.${c}`)
      .join(", ")} FROM saved_listings s JOIN listings l ON l.id = s.listing_id
      WHERE s.account_id = ? AND l.status = 'active' AND l.hidden_at IS NULL
      ORDER BY s.created_at DESC LIMIT 100`,
  )
    .bind(me)
    .all<ListingRow>();
  return toListings(env, results);
}
