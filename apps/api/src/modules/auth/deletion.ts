import type { Env } from "../../env";
import { setAccountListingsHidden } from "../market/public";
import { setProfileHidden } from "../people/public";
import { setAccountPostsHidden } from "../posts/public";
import { reindex } from "../search/indexer";
import { clearDeletionRow, saveDeletionRequest } from "./repository";

/**
 * Delete my account (ADR 0043). Confirming with the emailed code starts a 30-day wait: the
 * person is signed out everywhere and their profile, posts and listings are hidden. Signing in
 * during the wait cancels it and brings everything back; after it, the nightly job deletes the
 * account for good.
 */
export const DELETE_AFTER_DAYS = 30;
const DAY_MS = 86_400_000;

/** Confirmed: start the wait, sign out every session, hide everything. Returns when it ends. */
export async function requestDeletion(env: Env, accountId: string): Promise<string> {
  const now = new Date().toISOString();
  const deleteAfter = new Date(Date.now() + DELETE_AFTER_DAYS * DAY_MS).toISOString();
  await saveDeletionRequest(env, accountId, deleteAfter, now);
  await setHidden(env, accountId, now);
  return deleteAfter;
}

/** Signing in during the wait: cancel and show everything again. True if there was one. */
export async function cancelDeletionIfPending(env: Env, accountId: string): Promise<boolean> {
  if (!(await clearDeletionRow(env, accountId))) return false;
  await setHidden(env, accountId, null);
  return true;
}

/** Hides (a time) or shows (null) the profile, posts and listings, each through its module, then updates search. */
async function setHidden(env: Env, accountId: string, at: string | null) {
  const [, posts, listings] = await Promise.all([
    setProfileHidden(env, accountId, at),
    setAccountPostsHidden(env, accountId, at),
    setAccountListingsHidden(env, accountId, at),
  ]);
  // Search re-reads each one: hidden ones drop out, shown ones come back.
  await Promise.all([
    reindex(env, "person", accountId),
    ...posts.map((id) => reindex(env, "post", id)),
    ...listings.map((id) => reindex(env, "listing", id)),
  ]).catch(() => undefined);
}
