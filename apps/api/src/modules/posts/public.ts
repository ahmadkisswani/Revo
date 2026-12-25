/**
 * What other modules may ask the posts module (ADR 0053): a module reads only its own database,
 * so others call these instead of querying posts themselves.
 */
import type { Env } from "../../env";
import type { Caller } from "../../env";
import {
  eraseAuthorRows,
  likedCommentsOf,
  likedPostIdsOf,
  liveCommentForReport,
  livePostForReport,
  liveCommentsOf,
  postIdsOfAuthor,
  postPhotoIdsOfAuthor,
  postsCountRow,
  setAuthorPostsHiddenRows,
} from "./repository";
import { deleteComment, setCommentLike, setLike } from "./service";
import { createdPerDayRows, personalPostRows } from "./repository";

/** How many posts someone has outside groups (their profile shows it). */
export function postsCountOf(env: Env, accountId: string): Promise<number> {
  return postsCountRow(env, accountId);
}

// ---------------------------------------------------------------- account removal and reports (ADR 0056)

const quietly = (work: Promise<unknown>) => work.catch(() => undefined);

/**
 * Undoes what a leaving account did to other people's posts, through the posts module's own
 * actions so like and comment counts stay right: likes, comment likes, then comments (top-level
 * first, so their replies go with them). Each step is safe to repeat.
 */
export async function undoAccountActivity(env: Env, me: string): Promise<void> {
  const caller = {
    accountId: me,
    displayName: "",
    username: "",
    email: "",
    emailVerified: true,
    sessionId: "",
    via: "cookie",
  } satisfies Caller;
  for (const postId of await likedPostIdsOf(env, me)) await quietly(setLike(env, caller, postId, false));
  for (const row of await likedCommentsOf(env, me))
    await quietly(setCommentLike(env, me, row.post_id, row.comment_id, false));
  for (const row of await liveCommentsOf(env, me, true))
    await quietly(deleteComment(env, me, row.post_id, row.id));
  for (const row of await liveCommentsOf(env, me, false))
    await quietly(deleteComment(env, me, row.post_id, row.id));
}

/**
 * Erases a leaving account's posts and comments for good (kept as empty tombstones, since other
 * people's comments and links point at them), with their likes, views, saves, follows and blocks.
 * Returns the photos to delete from storage and the posts search should drop.
 */
export async function eraseAccountPosts(env: Env, me: string, now: string) {
  const photoIds = await postPhotoIdsOfAuthor(env, me);
  const postIds = await postIdsOfAuthor(env, me);
  await eraseAuthorRows(env, me, now);
  return { photoIds, postIds };
}

/** Hides (a time) or shows (null) every post of an account; returns their ids for search. */
export function setAccountPostsHidden(env: Env, accountId: string, at: string | null): Promise<string[]> {
  return setAuthorPostsHiddenRows(env, accountId, at);
}

/** A live post someone reports: its author, words and group (null if gone). */
export async function postForReport(env: Env, id: string) {
  const row = await livePostForReport(env, id);
  return row && { authorId: row.author_id, body: row.body, groupId: row.group_id, createdAt: row.created_at };
}

/** A live comment on a live post someone reports (null if gone). */
export async function commentForReport(env: Env, id: string, postId: string) {
  const row = await liveCommentForReport(env, id, postId);
  return row && { authorId: row.author_id, body: row.body, groupId: row.group_id, createdAt: row.created_at };
}

/** Posts, likes or comments made per day since that day (YYYY-MM-DD), for the admin dashboard. */
export function postsPerDay(
  env: Env,
  what: "posts" | "likes" | "comments",
  since: string,
): Promise<{ day: string; n: number }[]> {
  return createdPerDayRows(env, what, since);
}

/** Someone's own posts, comments and likes for "download my data" (ADR 0042, 0057). */
export function personalPostsData(env: Env, me: string) {
  return personalPostRows(env, me);
}

// ---------------------------------------------------------------- public links (ADR 0073)

import type { Post } from "@revo/contracts";
import { getPost, postsBy } from "./service";

/** No one signed in: the rules every visitor gets (no blocks of their own, no group memberships). */
const NOBODY = "";

/**
 * A post as someone who is not signed in may see it, or null: live (not removed, not hidden
 * with its author's account) and not in a private group. The caller still checks the author.
 */
export async function postForVisitor(env: Env, id: string): Promise<Post | null> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  return getPost(env, id, NOBODY).catch(() => null);
}

/** Someone's newest posts outside groups, as a visitor sees them (their public profile). */
export async function postsForVisitor(env: Env, authorId: string, limit: number): Promise<Post[]> {
  return (await postsBy(env, authorId, NOBODY, undefined, limit)).items;
}
