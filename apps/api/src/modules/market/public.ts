/**
 * What other modules may ask the market module (ADR 0053): a module reads only its own database,
 * so others call these instead of querying the market themselves.
 */
import type { Env } from "../../env";
import {
  eraseSellerRows,
  listingForReport,
  listingIdsOfSeller,
  listingPhotoIdsOfSeller,
  setSellerListingsHiddenRows,
} from "./repository";
import { createdPerDayRows, personalMarketRows } from "./repository";
import { reopenListingRow } from "./repository";
import { nowIso } from "../../lib/time";
import { searchChanged } from "../search/events";

/**
 * Erases a leaving account's listings for good: kept closed (buyers' conversations point at
 * them) without description or phone; saves gone; their name blanked in conversations (the app
 * shows "Deleted account"). Returns the photos to delete and the listings search should drop.
 */
export async function eraseAccountListings(env: Env, me: string, now: string) {
  const photoIds = await listingPhotoIdsOfSeller(env, me);
  const listingIds = await listingIdsOfSeller(env, me);
  await eraseSellerRows(env, me, now);
  return { photoIds, listingIds };
}

/** Hides (a time) or shows (null) every listing of an account; returns their ids for search. */
export function setAccountListingsHidden(env: Env, accountId: string, at: string | null): Promise<string[]> {
  return setSellerListingsHiddenRows(env, accountId, at);
}

/** A listing someone reports: its seller and title (null if there is none). */
export async function listingForReportOf(env: Env, id: string) {
  const row = await listingForReport(env, id);
  return row && { sellerId: row.seller_id, title: row.title, createdAt: row.created_at };
}

/** Listings or market messages made per day since that day (YYYY-MM-DD), for the admin dashboard. */
export function marketPerDay(
  env: Env,
  what: "listings" | "messages",
  since: string,
): Promise<{ day: string; n: number }[]> {
  return createdPerDayRows(env, what, since);
}

/** Someone's own listings and the market messages they sent, for "download my data" (ADR 0057). */
export function personalMarketData(env: Env, me: string) {
  return personalMarketRows(env, me);
}

/** Opens again a listing the AI closed by mistake (ADR 0067). */
export function adminReopenListing(env: Env, id: string): Promise<void> {
  return reopenListingRow(env, id, nowIso(), searchChanged("listing", id));
}

// ---------------------------------------------------------------- public links (ADR 0073)

import type { Listing } from "@revo/contracts";
import { getListing } from "./service";

/** A listing a visitor may see, or null: shown and still for sale or rent. */
export async function listingForVisitor(env: Env, id: string): Promise<Listing | null> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const listing = await getListing(env, id, null).catch(() => null);
  return listing?.status === "active" ? listing : null;
}
