import type { Env } from "../../env";
import { forgetActiveDays } from "../../lib/analytics";
import { photoStore } from "../../lib/photos";
import { eraseAccountCars } from "../garage/public";
import { leaveAllGroups } from "../groups/public";
import { eraseAccountListings } from "../market/public";
import { eraseAccountProfile, unfollowEveryone } from "../people/public";
import { forgetAccountPush } from "../push/public";
import { eraseAccountPosts, undoAccountActivity } from "../posts/public";
import { removeAccountFromSearch } from "../search/indexer";
import { deleteAccountRows, dueAccountIds, recordPurgeFailure } from "./repository";

/**
 * Deleting an account for good, after its 30-day wait (ADR 0043). Run by every cron run of hour
 * 02 UTC, a few accounts at a time (ADR 0064). Every step is safe to repeat, and the account row
 * goes last, so a run that stops halfway simply finishes on a later run.
 *
 * Each module erases its own rows (ADR 0056); this file only decides the order.
 *
 * Kept on purpose: messages in other people's chats and Market conversations (they show
 * "Deleted account"), and reports about the person (safety records).
 */
/** Per cron run; 12 runs in hour 02 make up to 60 accounts a day. */
const PER_RUN = 5;

/** Some accounts could not be deleted this run. They stay due and are tried again next run. */
export class AccountPurgeFailed extends Error {
  constructor(
    readonly deleted: string[],
    readonly failed: number,
    tried: number,
  ) {
    // No account ids or emails here: this message goes to the cron's Past Events. The ids are in
    // the per-account log lines.
    super(`${failed} of ${tried} accounts could not be deleted; tried again next run`);
    this.name = "AccountPurgeFailed";
  }
}

/**
 * Accounts whose wait is over (or one forced in development), deleted for good. With a
 * `deadline` (the cron's), no new account is started after it; the rest wait for the next run.
 * Every account is tried; if any failed, it throws `AccountPurgeFailed` at the end.
 */
export async function purgeDueAccounts(env: Env, force?: string, deadline?: number): Promise<string[]> {
  const due = await dueAccountIds(
    env,
    new Date().toISOString(),
    env.APP_ENV === "development" ? (force ?? null) : null,
    PER_RUN,
  );
  const done: string[] = [];
  let failed = 0;
  let tried = 0;
  for (const id of due) {
    if (deadline !== undefined && Date.now() >= deadline) break;
    tried++;
    try {
      await purgeAccount(env, id);
      done.push(id);
    } catch (error) {
      failed++;
      console.error(
        JSON.stringify({ msg: "account purge failed, retried next run", id, error: String(error) }),
      );
      // To the back of the queue, so an account that always fails never blocks the others.
      await recordPurgeFailure(env, id).catch(() => undefined);
    }
  }
  if (failed) throw new AccountPurgeFailed(done, failed, tried);
  return done;
}

/**
 * For the admin "purge now" button: the same work, but a partial failure is an answer, not an
 * error. The accounts that were deleted are really gone, and the rest are tried again later.
 */
export async function purgeNow(env: Env, force?: string): Promise<{ deleted: string[]; failed: number }> {
  try {
    return { deleted: await purgeDueAccounts(env, force), failed: 0 };
  } catch (error) {
    if (error instanceof AccountPurgeFailed) return { deleted: error.deleted, failed: error.failed };
    throw error;
  }
}

export async function purgeAccount(env: Env, me: string): Promise<void> {
  const photos = photoStore(env);
  const quietly = (work: Promise<unknown>) => work.catch(() => undefined);

  // --- What they did to other people's things: undone through each module's own actions, so
  // the like, comment, follower and member counts stay right. Groups they own are handed over.
  await undoAccountActivity(env, me);
  await unfollowEveryone(env, me);
  await leaveAllGroups(env, me);

  // --- Their own things: really erased (text, phone numbers, photos), not just hidden.
  const now = new Date().toISOString();
  const posts = await eraseAccountPosts(env, me, now);
  const listings = await eraseAccountListings(env, me, now);
  const carPhotos = await eraseAccountCars(env, me);
  const avatar = await eraseAccountProfile(env, me);
  await forgetActiveDays(env, me);
  // Phones and browsers: no pushes for an account that is gone (ADR 0080).
  await forgetAccountPush(env, me);

  await Promise.all(
    [...posts.photoIds, ...listings.photoIds, ...carPhotos].map((id) => quietly(photos.delete(id))),
  );
  if (avatar) await quietly(photos.delete(avatar));

  // Search: everything of theirs drops out.
  await removeAccountFromSearch(env, me, posts.postIds, listings.listingIds);

  // Last: the account itself, so a stopped run is picked up again next night.
  await deleteAccountRows(env, me);
  console.log(JSON.stringify({ msg: "account deleted for good", id: me }));
}
