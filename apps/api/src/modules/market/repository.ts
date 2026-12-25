import type { Listing, ListingCategory, ListingKind, PartCondition, PartType } from "@revo/contracts";
import type { Env } from "../../env";
import type { RevoEvent } from "../../events";
import { outboxInsert } from "../../lib/outbox";

/**
 * All SQL of the market module (ADR 0052). No rules here (who may change a listing, when it is
 * closed, how many photos): the service decides; these functions only read and write rows.
 * "Shown" means not hidden by moderation.
 */

export interface ListingRow {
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

export interface ConversationRow {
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

// ---------------------------------------------------------------- listings

/** Gallery photo ids of these listings, in order. */
export const galleryRows = (env: Env, listingIds: string[]) =>
  env.MARKET_DB.prepare(
    `SELECT listing_id, photo_id FROM listing_photos WHERE listing_id IN (SELECT value FROM json_each(?))
      ORDER BY listing_id, position`,
  )
    .bind(JSON.stringify(listingIds))
    .all<{ listing_id: string; photo_id: string }>()
    .then((r) => r.results);

export const shownListingRow = (env: Env, id: string) =>
  env.MARKET_DB.prepare(`SELECT ${LISTING_COLUMNS} FROM listings WHERE id = ? AND hidden_at IS NULL`)
    .bind(id)
    .first<ListingRow>();

/** Saves a new listing with its search event. Throws the database error (UNIQUE: car already listed). */
export async function insertListing(env: Env, row: ListingRow, at: string, event: RevoEvent) {
  const db = env.MARKET_DB;
  const columns = LISTING_COLUMNS.split(", ");
  await db.batch([
    db
      .prepare(
        `INSERT INTO listings (${LISTING_COLUMNS}, updated_at) VALUES (${columns.map(() => "?").join(", ")}, ?)`,
      )
      .bind(...columns.map((column) => row[column as keyof ListingRow]), at),
    outboxInsert(db, event),
  ]);
}

export interface BrowseQuery {
  kind?: ListingKind;
  category?: ListingCategory;
  partType?: PartType;
  /** Only these ids (from the search index). */
  ids?: string[];
  /** Every word must be in the title. */
  titleWords?: string[];
  make?: string;
  /** After this (created_at, id), newest first. */
  after?: { createdAt: string; id: string } | null;
  limit: number;
}

/** Active, shown listings that match, newest first. */
export async function activeListingRows(env: Env, q: BrowseQuery): Promise<ListingRow[]> {
  const where = ["status = 'active'", "hidden_at IS NULL"];
  const params: (string | number)[] = [];
  if (q.kind) {
    where.push("kind = ?");
    params.push(q.kind);
  }
  if (q.category) {
    where.push("category = ?");
    params.push(q.category);
  }
  if (q.partType) {
    where.push("part_type = ?");
    params.push(q.partType);
  }
  if (q.ids) {
    where.push("id IN (SELECT value FROM json_each(?))");
    params.push(JSON.stringify(q.ids));
  }
  for (const word of q.titleWords ?? []) {
    // Escaped so % and _ are literal.
    where.push("title LIKE ? ESCAPE '\\'");
    params.push(`%${word.replace(/[\\%_]/g, (m) => `\\${m}`)}%`);
  }
  if (q.make) {
    where.push("make = ? COLLATE NOCASE");
    params.push(q.make);
  }
  if (q.after) {
    where.push("(created_at < ? OR (created_at = ? AND id < ?))");
    params.push(q.after.createdAt, q.after.createdAt, q.after.id);
  }
  const { results } = await env.MARKET_DB.prepare(
    `SELECT ${LISTING_COLUMNS} FROM listings WHERE ${where.join(" AND ")}
      ORDER BY created_at DESC, id DESC LIMIT ?`,
  )
    .bind(...params, q.limit)
    .all<ListingRow>();
  return results;
}

export const activeListingRowsOfSeller = (env: Env, sellerId: string) =>
  env.MARKET_DB.prepare(
    `SELECT ${LISTING_COLUMNS} FROM listings WHERE seller_id = ? AND status = 'active' AND hidden_at IS NULL ORDER BY created_at DESC LIMIT 50`,
  )
    .bind(sellerId)
    .all<ListingRow>()
    .then((r) => r.results);

/** All of a seller's listings (closed and hidden too), newest first. */
export const listingRowsOfSeller = (env: Env, sellerId: string) =>
  env.MARKET_DB.prepare(
    `SELECT ${LISTING_COLUMNS} FROM listings WHERE seller_id = ? ORDER BY created_at DESC LIMIT 50`,
  )
    .bind(sellerId)
    .all<ListingRow>()
    .then((r) => r.results);

/** Active, shown listings by id (in no order). */
export const activeListingRowsByIds = (env: Env, ids: string[]) =>
  env.MARKET_DB.prepare(
    `SELECT ${LISTING_COLUMNS} FROM listings WHERE status = 'active' AND hidden_at IS NULL AND id IN (SELECT value FROM json_each(?))`,
  )
    .bind(JSON.stringify(ids))
    .all<ListingRow>()
    .then((r) => r.results);

/** null keeps the old value. Saved with its search event. */
export async function updateListingRow(
  env: Env,
  id: string,
  change: {
    price: number | null;
    city: string | null;
    description: string | null;
    phone: string | null;
    whatsapp: 0 | 1 | null;
    at: string;
  },
  event: RevoEvent,
) {
  const db = env.MARKET_DB;
  await db.batch([
    db
      .prepare(
        `UPDATE listings SET price = COALESCE(?, price), city = COALESCE(?, city),
                description = COALESCE(?, description), phone = COALESCE(?, phone),
                whatsapp = COALESCE(?, whatsapp), updated_at = ? WHERE id = ?`,
      )
      .bind(change.price, change.city, change.description, change.phone, change.whatsapp, change.at, id),
    outboxInsert(db, event),
  ]);
}

/** Closes an active listing (no change if it is already closed), with its search event. */
export async function closeListingRow(env: Env, id: string, at: string, event: RevoEvent) {
  const db = env.MARKET_DB;
  await db.batch([
    db
      .prepare(
        "UPDATE listings SET status = 'closed', closed_at = ?, updated_at = ? WHERE id = ? AND status = 'active'",
      )
      .bind(at, at, id),
    outboxInsert(db, event),
  ]);
}

// ---------------------------------------------------------------- gallery

export const photoCountOfListing = (env: Env, listingId: string) =>
  env.MARKET_DB.prepare("SELECT COUNT(*) AS n FROM listing_photos WHERE listing_id = ?")
    .bind(listingId)
    .first<{ n: number }>()
    .then((row) => row?.n ?? 0);

/** Adds the photo at the end of the gallery (position worked out in the same statement). */
export const appendListingPhoto = (env: Env, listingId: string, photoId: string, at: string) =>
  env.MARKET_DB.prepare(
    `INSERT INTO listing_photos (listing_id, photo_id, position, created_at)
     VALUES (?, ?, (SELECT COALESCE(MAX(position), -1) + 1 FROM listing_photos WHERE listing_id = ?), ?)`,
  )
    .bind(listingId, photoId, listingId, at)
    .run();

/** True when the photo was in that listing's gallery. */
export const deleteListingPhoto = async (env: Env, listingId: string, photoId: string) =>
  ((
    await env.MARKET_DB.prepare("DELETE FROM listing_photos WHERE listing_id = ? AND photo_id = ?")
      .bind(listingId, photoId)
      .run()
  ).meta.changes ?? 0) > 0;

// ---------------------------------------------------------------- conversations

const CONVERSATION_SELECT = `
  SELECT c.id, c.listing_id, c.buyer_id, c.buyer_name, c.seller_id, c.seller_name, c.last_message_at,
         c.last_message_body, c.last_sender_id, c.buyer_last_read_at, c.seller_last_read_at,
         l.title AS listing_title
    FROM conversations c JOIN listings l ON l.id = c.listing_id`;

export const conversationRow = (env: Env, id: string) =>
  env.MARKET_DB.prepare(`${CONVERSATION_SELECT} WHERE c.id = ?`).bind(id).first<ConversationRow>();

export const conversationRowOf = (env: Env, listingId: string, buyerId: string) =>
  env.MARKET_DB.prepare(`${CONVERSATION_SELECT} WHERE c.listing_id = ? AND c.buyer_id = ?`)
    .bind(listingId, buyerId)
    .first<ConversationRow>();

/** A buyer's message: starts the conversation the first time, continues it after, in one batch. */
export async function saveBuyerMessage(
  env: Env,
  m: {
    listingId: string;
    buyer: { id: string; name: string };
    seller: { id: string; name: string };
    body: string;
    at: string;
    conversationId: string;
    messageId: string;
  },
) {
  const db = env.MARKET_DB;
  await db.batch([
    db
      .prepare(
        `INSERT INTO conversations (id, listing_id, buyer_id, buyer_name, seller_id, seller_name, created_at,
                                  last_message_at, last_message_body, last_sender_id, buyer_last_read_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (listing_id, buyer_id) DO UPDATE SET
         last_message_at = excluded.last_message_at, last_message_body = excluded.last_message_body,
         last_sender_id = excluded.last_sender_id, buyer_last_read_at = excluded.buyer_last_read_at`,
      )
      .bind(
        m.conversationId,
        m.listingId,
        m.buyer.id,
        m.buyer.name,
        m.seller.id,
        m.seller.name,
        m.at,
        m.at,
        m.body,
        m.buyer.id,
        m.at,
      ),
    db
      .prepare(
        `INSERT INTO messages (id, conversation_id, sender_id, body, created_at)
       VALUES (?, (SELECT id FROM conversations WHERE listing_id = ? AND buyer_id = ?), ?, ?, ?)`,
      )
      .bind(m.messageId, m.listingId, m.buyer.id, m.buyer.id, m.body, m.at),
  ]);
}

type ReadColumn = "buyer_last_read_at" | "seller_last_read_at";

/** A reply in a conversation: the message, the conversation's last message and my read time. */
export async function saveReply(
  env: Env,
  m: {
    conversationId: string;
    messageId: string;
    senderId: string;
    body: string;
    at: string;
    readColumn: ReadColumn;
  },
) {
  const db = env.MARKET_DB;
  await db.batch([
    db
      .prepare(
        "INSERT INTO messages (id, conversation_id, sender_id, body, created_at) VALUES (?, ?, ?, ?, ?)",
      )
      .bind(m.messageId, m.conversationId, m.senderId, m.body, m.at),
    db
      .prepare(
        `UPDATE conversations SET last_message_at = ?, last_message_body = ?, last_sender_id = ?, ${m.readColumn} = ?
        WHERE id = ?`,
      )
      .bind(m.at, m.body, m.senderId, m.at, m.conversationId),
  ]);
}

/** My newest 50 conversations as buyer and as seller (two indexed queries instead of one OR). */
export async function conversationRowsOf(env: Env, me: string) {
  const db = env.MARKET_DB;
  const [asBuyer, asSeller] = await db.batch<ConversationRow>([
    db
      .prepare(`${CONVERSATION_SELECT} WHERE c.buyer_id = ? ORDER BY c.last_message_at DESC LIMIT 50`)
      .bind(me),
    db
      .prepare(`${CONVERSATION_SELECT} WHERE c.seller_id = ? ORDER BY c.last_message_at DESC LIMIT 50`)
      .bind(me),
  ]);
  return { asBuyer: asBuyer?.results ?? [], asSeller: asSeller?.results ?? [] };
}

/** Up to 200 messages after that time, oldest first. */
export const messageRowsAfter = (env: Env, conversationId: string, after: string) =>
  env.MARKET_DB.prepare(
    `SELECT id, sender_id, body, created_at FROM messages
      WHERE conversation_id = ? AND created_at > ?
      ORDER BY created_at, id LIMIT 200`,
  )
    .bind(conversationId, after)
    .all<{ id: string; sender_id: string; body: string; created_at: string }>()
    .then((r) => r.results);

export const markConversationRead = (env: Env, conversationId: string, readColumn: ReadColumn, at: string) =>
  env.MARKET_DB.prepare(`UPDATE conversations SET ${readColumn} = ? WHERE id = ?`)
    .bind(at, conversationId)
    .run();

// ---------------------------------------------------------------- search (ADR 0017)

export type SearchRow = Pick<
  ListingRow,
  "id" | "title" | "make" | "model" | "year" | "part_type" | "city" | "description" | "created_at"
>;
const SEARCH_COLUMNS = "id, title, make, model, year, part_type, city, description, created_at";

export const activeSearchRow = (env: Env, id: string) =>
  env.MARKET_DB.prepare(
    `SELECT ${SEARCH_COLUMNS} FROM listings WHERE id = ? AND status = 'active' AND hidden_at IS NULL`,
  )
    .bind(id)
    .first<SearchRow>();

/** Active, shown listings in (created_at, id) order after the "created_at|id" cursor. */
export const activeSearchRowsAfter = (env: Env, after: string | null, limit: number) =>
  env.MARKET_DB.prepare(
    `SELECT ${SEARCH_COLUMNS} FROM listings WHERE status = 'active' AND hidden_at IS NULL AND (?1 IS NULL OR created_at || '|' || id > ?1)
      ORDER BY created_at, id LIMIT ?2`,
  )
    .bind(after, limit)
    .all<SearchRow>()
    .then((r) => r.results);

// ---------------------------------------------------------------- saved (bookmarks)

export const saveListingFor = (env: Env, me: string, id: string, at: string) =>
  env.MARKET_DB.prepare(
    "INSERT INTO saved_listings (account_id, listing_id, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING",
  )
    .bind(me, id, at)
    .run();

export const unsaveListingFor = (env: Env, me: string, id: string) =>
  env.MARKET_DB.prepare("DELETE FROM saved_listings WHERE account_id = ? AND listing_id = ?")
    .bind(me, id)
    .run();

/** My saved listings that are active and shown, newest saved first. */
export const savedActiveListingRows = (env: Env, me: string) =>
  env.MARKET_DB.prepare(
    `SELECT ${LISTING_COLUMNS.split(", ")
      .map((c) => `l.${c}`)
      .join(", ")} FROM saved_listings s JOIN listings l ON l.id = s.listing_id
      WHERE s.account_id = ? AND l.status = 'active' AND l.hidden_at IS NULL
      ORDER BY s.created_at DESC LIMIT 100`,
  )
    .bind(me)
    .all<ListingRow>()
    .then((r) => r.results);

// ---------------------------------------------------------------- account removal and reports (ADR 0056)

/** Photo ids of every listing by `seller`. */
export const listingPhotoIdsOfSeller = (env: Env, seller: string) =>
  env.MARKET_DB.prepare(
    "SELECT lp.photo_id FROM listing_photos lp JOIN listings l ON l.id = lp.listing_id WHERE l.seller_id = ?",
  )
    .bind(seller)
    .all<{ photo_id: string }>()
    .then((r) => r.results.map((row) => row.photo_id));

/** Ids of every listing by `seller`. */
export const listingIdsOfSeller = (env: Env, seller: string) =>
  env.MARKET_DB.prepare("SELECT id FROM listings WHERE seller_id = ?")
    .bind(seller)
    .all<{ id: string }>()
    .then((r) => r.results.map((row) => row.id));

/**
 * Erases a seller's rows in one batch: listing photos gone; listings kept closed (buyers'
 * conversations point at them) without description or phone; saves gone; their name blanked in
 * conversations.
 */
export async function eraseSellerRows(env: Env, me: string, now: string): Promise<void> {
  const db = env.MARKET_DB;
  await db.batch([
    db
      .prepare("DELETE FROM listing_photos WHERE listing_id IN (SELECT id FROM listings WHERE seller_id = ?)")
      .bind(me),
    db
      .prepare(
        "UPDATE listings SET status = 'closed', closed_at = COALESCE(closed_at, ?1), description = NULL, phone = NULL, whatsapp = 0, seller_name = '' WHERE seller_id = ?2",
      )
      .bind(now, me),
    db.prepare("DELETE FROM saved_listings WHERE account_id = ?").bind(me),
    db.prepare("UPDATE conversations SET buyer_name = '' WHERE buyer_id = ?").bind(me),
    db.prepare("UPDATE conversations SET seller_name = '' WHERE seller_id = ?").bind(me),
  ]);
}

/** Hides (a time) or shows (null) every listing by `seller`; returns their ids. */
export const setSellerListingsHiddenRows = (env: Env, seller: string, at: string | null) =>
  env.MARKET_DB.prepare("UPDATE listings SET hidden_at = ? WHERE seller_id = ? RETURNING id")
    .bind(at, seller)
    .all<{ id: string }>()
    .then((r) => r.results.map((row) => row.id));

/** A listing's seller and title (any status). */
export const listingForReport = (env: Env, id: string) =>
  env.MARKET_DB.prepare("SELECT seller_id, title, created_at FROM listings WHERE id = ?")
    .bind(id)
    .first<{ seller_id: string; title: string; created_at: string }>();

// ---------------------------------------------------------------- admin dashboard and data export (ADR 0057)

/** Listings or messages made per day since that day (the admin dashboard). */
export const createdPerDayRows = (env: Env, table: "listings" | "messages", since: string) =>
  env.MARKET_DB.prepare(
    `SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS n FROM ${table} WHERE created_at >= ? GROUP BY day ORDER BY day`,
  )
    .bind(since)
    .all<{ day: string; n: number }>()
    .then((r) => r.results);

/** Someone's own listings and the messages they sent, as stored ("download my data"). */
export async function personalMarketRows(env: Env, me: string) {
  const [listings, marketMessages] = await env.MARKET_DB.batch<Record<string, unknown>>([
    env.MARKET_DB.prepare("SELECT * FROM listings WHERE seller_id = ?").bind(me),
    env.MARKET_DB.prepare("SELECT conversation_id, body, created_at FROM messages WHERE sender_id = ?").bind(
      me,
    ),
  ]);
  return { listings: listings!.results, marketMessages: marketMessages!.results };
}

/**
 * Opens again a listing the AI closed by mistake (ADR 0067). Not when the seller has since put
 * the same car on sale again (only one open listing per car).
 */
export async function reopenListingRow(env: Env, id: string, at: string, event: RevoEvent) {
  const db = env.MARKET_DB;
  await db.batch([
    db
      .prepare(
        `UPDATE listings SET status = 'active', closed_at = NULL, updated_at = ? WHERE id = ? AND status = 'closed'
           AND (car_id IS NULL OR NOT EXISTS (SELECT 1 FROM listings o WHERE o.car_id = listings.car_id AND o.status = 'active'))`,
      )
      .bind(at, id),
    outboxInsert(db, event),
  ]);
}
