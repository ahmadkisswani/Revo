import type { Caller, Env } from "../../env";
import { photoStore } from "../../lib/photos";
import { reindex } from "../search/indexer";
import { deleteComment, setCommentLike, setLike } from "../posts/service";
import { setFollow } from "../people/service";
import { leaveGroup } from "../groups/service";

/**
 * Deleting an account for good, after its 30-day wait (ADR 0043). Run by the nightly job, a few
 * accounts at a time. Every step is safe to repeat, and the account row goes last, so a run that
 * stops halfway simply finishes next night.
 *
 * Kept on purpose: messages in other people's chats and Market conversations (they show
 * "Deleted account"), and reports about the person (safety records).
 */
const PER_RUN = 5;

/** Accounts whose wait is over (or one forced in development), deleted for good. */
export async function purgeDueAccounts(env: Env, force?: string): Promise<string[]> {
  const now = new Date().toISOString();
  const { results } = await env.AUTH_DB.prepare(
    `SELECT id FROM accounts
      WHERE delete_after IS NOT NULL AND (delete_after <= ?1 OR id = ?2)
      ORDER BY delete_after LIMIT ?3`,
  )
    .bind(now, env.APP_ENV === "development" ? (force ?? null) : null, PER_RUN)
    .all<{ id: string }>();
  const done: string[] = [];
  for (const { id } of results) {
    try {
      await purgeAccount(env, id);
      done.push(id);
    } catch (error) {
      console.error(
        JSON.stringify({ msg: "account purge failed, retried next night", id, error: String(error) }),
      );
    }
  }
  return done;
}

async function ids(db: D1Database, sql: string, ...params: unknown[]) {
  const { results } = await db
    .prepare(sql)
    .bind(...params)
    .all<Record<string, string>>();
  return results;
}

export async function purgeAccount(env: Env, me: string): Promise<void> {
  const photos = photoStore(env);
  const caller = {
    accountId: me,
    displayName: "",
    username: "",
    email: "",
    emailVerified: true,
    sessionId: "",
    via: "cookie",
  } satisfies Caller;
  const quietly = (work: Promise<unknown>) => work.catch(() => undefined);

  // --- What they did to other people's things: undone through the app's own actions, so the
  // like, comment and follower counts stay right.
  for (const row of await ids(env.POSTS_DB, "SELECT post_id FROM likes WHERE account_id = ?", me))
    await quietly(setLike(env, caller, row.post_id!, false));
  for (const row of await ids(
    env.POSTS_DB,
    "SELECT c.post_id, cl.comment_id FROM comment_likes cl JOIN comments c ON c.id = cl.comment_id WHERE cl.account_id = ?",
    me,
  ))
    await quietly(setCommentLike(env, me, row.post_id!, row.comment_id!, false));
  for (const row of await ids(
    env.POSTS_DB,
    "SELECT post_id, id FROM comments WHERE author_id = ? AND deleted_at IS NULL AND parent_id IS NULL",
    me,
  ))
    await quietly(deleteComment(env, me, row.post_id!, row.id!));
  for (const row of await ids(
    env.POSTS_DB,
    "SELECT post_id, id FROM comments WHERE author_id = ? AND deleted_at IS NULL",
    me,
  ))
    await quietly(deleteComment(env, me, row.post_id!, row.id!));
  for (const row of await ids(env.PEOPLE_DB, "SELECT followee_id FROM follows WHERE follower_id = ?", me))
    await quietly(setFollow(env, me, row.followee_id!, false));
  for (const row of await ids(
    env.GROUPS_DB,
    "SELECT group_id FROM group_members WHERE account_id = ? AND role != 'owner'",
    me,
  ))
    await quietly(leaveGroup(env, me, row.group_id!));
  await handOverGroups(env, me);

  // --- Their own things: really erased (text, phone numbers, photos), not just hidden.
  const now = new Date().toISOString();
  const postPhotos = await ids(
    env.POSTS_DB,
    "SELECT pp.photo_id FROM post_photos pp JOIN posts p ON p.id = pp.post_id WHERE p.author_id = ?",
    me,
  );
  const listingPhotos = await ids(
    env.MARKET_DB,
    "SELECT lp.photo_id FROM listing_photos lp JOIN listings l ON l.id = lp.listing_id WHERE l.seller_id = ?",
    me,
  );
  const carPhotos = await ids(
    env.GARAGE_DB,
    "SELECT photo_id FROM cars WHERE owner_id = ? AND photo_id IS NOT NULL",
    me,
  );
  const avatar = await ids(
    env.PEOPLE_DB,
    "SELECT avatar_photo_id FROM profiles WHERE id = ? AND avatar_photo_id IS NOT NULL",
    me,
  );
  const myPosts = await ids(env.POSTS_DB, "SELECT id FROM posts WHERE author_id = ?", me);
  const myListings = await ids(env.MARKET_DB, "SELECT id FROM listings WHERE seller_id = ?", me);

  await env.POSTS_DB.batch([
    env.POSTS_DB.prepare(
      "DELETE FROM post_photos WHERE post_id IN (SELECT id FROM posts WHERE author_id = ?)",
    ).bind(me),
    env.POSTS_DB.prepare("DELETE FROM post_tags WHERE author_id = ?").bind(me),
    // Kept as empty tombstones (other people's comments and links point at them), with no words.
    env.POSTS_DB.prepare(
      "UPDATE posts SET body = NULL, car_title = NULL, topic = NULL, author_name = '', deleted_at = COALESCE(deleted_at, ?) WHERE author_id = ?",
    ).bind(now, me),
    env.POSTS_DB.prepare(
      "UPDATE comments SET body = '', gif = NULL, author_name = '', deleted_at = COALESCE(deleted_at, ?) WHERE author_id = ?",
    ).bind(now, me),
    env.POSTS_DB.prepare("DELETE FROM likes WHERE account_id = ?").bind(me),
    env.POSTS_DB.prepare("DELETE FROM comment_likes WHERE account_id = ?").bind(me),
    env.POSTS_DB.prepare("DELETE FROM post_views WHERE account_id = ?").bind(me),
    env.POSTS_DB.prepare("DELETE FROM saved_posts WHERE account_id = ?").bind(me),
    env.POSTS_DB.prepare("DELETE FROM followings WHERE follower_id = ?1 OR followee_id = ?1").bind(me),
    env.POSTS_DB.prepare("DELETE FROM blocks WHERE blocker_id = ?1 OR blocked_id = ?1").bind(me),
  ]);
  await env.MARKET_DB.batch([
    env.MARKET_DB.prepare(
      "DELETE FROM listing_photos WHERE listing_id IN (SELECT id FROM listings WHERE seller_id = ?)",
    ).bind(me),
    // Kept closed (buyers' conversations point at them), without description or phone number.
    env.MARKET_DB.prepare(
      "UPDATE listings SET status = 'closed', closed_at = COALESCE(closed_at, ?1), description = NULL, phone = NULL, whatsapp = 0, seller_name = '' WHERE seller_id = ?2",
    ).bind(now, me),
    env.MARKET_DB.prepare("DELETE FROM saved_listings WHERE account_id = ?").bind(me),
    // Their name in buyers' and sellers' conversations: the app shows "Deleted account".
    env.MARKET_DB.prepare("UPDATE conversations SET buyer_name = '' WHERE buyer_id = ?").bind(me),
    env.MARKET_DB.prepare("UPDATE conversations SET seller_name = '' WHERE seller_id = ?").bind(me),
  ]);
  await env.GARAGE_DB.prepare("DELETE FROM cars WHERE owner_id = ?").bind(me).run();
  await env.PEOPLE_DB.batch([
    // People who followed them: one less "following" each.
    env.PEOPLE_DB.prepare(
      "UPDATE profiles SET following_count = MAX(0, following_count - 1) WHERE id IN (SELECT follower_id FROM follows WHERE followee_id = ?)",
    ).bind(me),
    env.PEOPLE_DB.prepare("DELETE FROM follows WHERE follower_id = ?1 OR followee_id = ?1").bind(me),
    env.PEOPLE_DB.prepare("DELETE FROM blocks WHERE blocker_id = ?1 OR blocked_id = ?1").bind(me),
    env.PEOPLE_DB.prepare("DELETE FROM private_details WHERE account_id = ?").bind(me),
    env.PEOPLE_DB.prepare("DELETE FROM notes WHERE account_id = ?").bind(me),
    env.PEOPLE_DB.prepare("DELETE FROM suggestion_hides WHERE account_id = ?1 OR person_id = ?1").bind(me),
    env.PEOPLE_DB.prepare("DELETE FROM profiles WHERE id = ?").bind(me),
  ]);
  await env.ANALYTICS_DB.prepare("DELETE FROM active_days WHERE account_id = ?").bind(me).run();

  await Promise.all(
    [...postPhotos, ...listingPhotos, ...carPhotos].map((row) => quietly(photos.delete(row.photo_id!))),
  );
  if (avatar[0]?.avatar_photo_id) await quietly(photos.delete(avatar[0].avatar_photo_id));

  // Search: everything of theirs drops out.
  await quietly(
    Promise.all([
      reindex(env, "person", me),
      ...myPosts.map((p) => reindex(env, "post", p.id!)),
      ...myListings.map((l) => reindex(env, "listing", l.id!)),
    ]),
  );

  // Last: the account itself, so a stopped run is picked up again next night.
  await env.AUTH_DB.batch([
    env.AUTH_DB.prepare("DELETE FROM sessions WHERE account_id = ?").bind(me),
    env.AUTH_DB.prepare("DELETE FROM admins WHERE account_id = ?").bind(me),
    env.AUTH_DB.prepare("DELETE FROM passkeys WHERE account_id = ?").bind(me),
    env.AUTH_DB.prepare("DELETE FROM passkey_challenges WHERE account_id = ?").bind(me),
    env.AUTH_DB.prepare("DELETE FROM identities WHERE account_id = ?").bind(me),
    env.AUTH_DB.prepare("DELETE FROM email_codes WHERE account_id = ?").bind(me),
    env.AUTH_DB.prepare("DELETE FROM deletion_codes WHERE account_id = ?").bind(me),
    env.AUTH_DB.prepare("DELETE FROM accounts WHERE id = ?").bind(me),
  ]);
  console.log(JSON.stringify({ msg: "account deleted for good", id: me }));
}

/**
 * Groups they own pass to the longest-standing moderator, else the longest-standing member, so
 * other people's group doesn't vanish. A group with nobody else in it is deleted.
 */
async function handOverGroups(env: Env, me: string) {
  const db = env.GROUPS_DB;
  for (const { group_id } of await ids(
    db,
    "SELECT group_id FROM group_members WHERE account_id = ? AND role = 'owner'",
    me,
  )) {
    const heir = await db
      .prepare(
        `SELECT account_id FROM group_members
          WHERE group_id = ? AND account_id != ? AND status = 'active'
          ORDER BY CASE role WHEN 'moderator' THEN 0 ELSE 1 END, joined_at LIMIT 1`,
      )
      .bind(group_id, me)
      .first<{ account_id: string }>();
    const now = new Date().toISOString();
    await db.batch([
      ...(heir
        ? [
            db
              .prepare("UPDATE group_members SET role = 'owner' WHERE group_id = ? AND account_id = ?")
              .bind(group_id, heir.account_id),
            db.prepare("UPDATE groups SET owner_id = ? WHERE id = ?").bind(heir.account_id, group_id),
            db
              .prepare("UPDATE groups SET member_count = MAX(0, member_count - 1) WHERE id = ?")
              .bind(group_id),
          ]
        : [
            db
              .prepare("UPDATE groups SET deleted_at = COALESCE(deleted_at, ?) WHERE id = ?")
              .bind(now, group_id),
          ]),
      db.prepare("DELETE FROM group_members WHERE group_id = ? AND account_id = ?").bind(group_id, me),
    ]);
  }
}
