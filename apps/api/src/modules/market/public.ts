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
  return row && { sellerId: row.seller_id, title: row.title };
}
