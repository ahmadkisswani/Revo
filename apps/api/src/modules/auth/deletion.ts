import type { Env } from "../../env";
import { reindex } from "../search/indexer";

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
  await env.AUTH_DB.batch([
    env.AUTH_DB.prepare("UPDATE accounts SET delete_after = ? WHERE id = ?").bind(deleteAfter, accountId),
    env.AUTH_DB.prepare(
      "UPDATE sessions SET revoked_at = ? WHERE account_id = ? AND revoked_at IS NULL",
    ).bind(now, accountId),
    env.AUTH_DB.prepare("DELETE FROM deletion_codes WHERE account_id = ?").bind(accountId),
  ]);
  await setHidden(env, accountId, now);
  return deleteAfter;
}

/** Signing in during the wait: cancel and show everything again. True if there was one. */
export async function cancelDeletionIfPending(env: Env, accountId: string): Promise<boolean> {
  const row = await env.AUTH_DB.prepare(
    "UPDATE accounts SET delete_after = NULL WHERE id = ? AND delete_after IS NOT NULL RETURNING id",
  )
    .bind(accountId)
    .first();
  if (!row) return false;
  await setHidden(env, accountId, null);
  return true;
}

/** Hides (a time) or shows (null) the profile, posts and listings, then updates search. */
async function setHidden(env: Env, accountId: string, at: string | null) {
  const [, posts, listings] = await Promise.all([
    env.PEOPLE_DB.prepare("UPDATE profiles SET hidden_at = ? WHERE id = ?").bind(at, accountId).run(),
    env.POSTS_DB.prepare("UPDATE posts SET hidden_at = ? WHERE author_id = ? RETURNING id")
      .bind(at, accountId)
      .all<{ id: string }>(),
    env.MARKET_DB.prepare("UPDATE listings SET hidden_at = ? WHERE seller_id = ? RETURNING id")
      .bind(at, accountId)
      .all<{ id: string }>(),
  ]);
  // Search re-reads each one: hidden ones drop out, shown ones come back.
  await Promise.all([
    reindex(env, "person", accountId),
    ...posts.results.map((p) => reindex(env, "post", p.id)),
    ...listings.results.map((l) => reindex(env, "listing", l.id)),
  ]).catch(() => undefined);
}
