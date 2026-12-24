import { storedGif } from "../../lib/gifs";
import { assertCanPost, canReadGroup, groupsIModerate, isGroupModerator } from "../groups/service";
import { avatarUrls } from "../people/service";
import { extractTags, MAX_POST_PHOTOS, type TrendingTag } from "@revo/contracts";
import type {
  CommentPage,
  LikeState,
  Post,
  PostComment,
  PostInput,
  PostKind,
  PostPage,
} from "@revo/contracts";
import type { Caller, Env } from "../../env";
import type {
  CarAdded,
  CommentAdded,
  PersonFollowed,
  PostCreated,
  PostLiked,
  PersonBlocked,
} from "../../events";
import { newId } from "../../lib/crypto";
import { decodeCursor, encodeCursor } from "../../lib/cursor";
import { ApiError } from "../../lib/errors";
import type { SearchDoc } from "@revo/search";
import { searchChanged } from "../search/events";
import { outboxInsert } from "../../lib/outbox";
import type { PhotoStore, PhotoType } from "../../lib/photos";
import { nowIso } from "../../lib/time";
import { carsByIds } from "../garage/public";
import { sharedRefs } from "./shared";

export const FEED_PAGE_SIZE = 20;

/**
 * Posts per page: the app asks for a few at a time while you scroll (like other social apps), so
 * the first screen comes fast. Between 3 and FEED_PAGE_SIZE; the full size if not asked.
 */
export function pageSize(limit?: number): number {
  return limit && Number.isFinite(limit)
    ? Math.min(FEED_PAGE_SIZE, Math.max(3, Math.floor(limit)))
    : FEED_PAGE_SIZE;
}
export const COMMENT_PAGE_SIZE = 50;

export interface PostRow {
  id: string;
  /** The group it was posted in (ADR 0030), or null. */
  group_id: string | null;
  kind: PostKind;
  author_id: string;
  author_name: string;
  body: string | null;
  car_id: string | null;
  car_title: string | null;
  like_count: number;
  comment_count: number;
  created_at: string;
  edited_at: string | null;
  pinned_comment_id: string | null;
  question: number;
  answer_id: string | null;
  topic: string | null;
  /** A shared post or listing (ADR 0051), or null. */
  shared_kind?: "post" | "listing" | null;
  shared_id?: string | null;
}

interface CommentRow {
  id: string;
  /** {id, w, h} JSON of a GIF (ADR 0034). */
  gif?: string | null;
  post_id: string;
  parent_id: string | null;
  edited_at: string | null;
  like_count: number;
  author_id: string;
  author_name: string;
  body: string;
  created_at: string;
}

export const POST_COLUMNS =
  "id, kind, author_id, author_name, body, car_id, car_title, like_count, comment_count, created_at, edited_at, pinned_comment_id, group_id, question, answer_id, topic, shared_kind, shared_id";
const COMMENT_COLUMNS =
  "id, post_id, parent_id, author_id, author_name, body, created_at, edited_at, like_count, gif";

const photoUrl = (photoId: string) => `/api/v1/photos/${photoId}`;

/**
 * Adds each author's picture (one query for the whole list, replies included), so the app shows
 * avatars without one extra request per person (the N+1 from the security review).
 */
async function withAvatars<T extends { author: { id: string }; replies?: T[] }>(
  env: Env,
  items: T[],
): Promise<T[]> {
  const ids = items.flatMap((item) => [
    item.author.id,
    ...(item.replies ?? []).map((reply) => reply.author.id),
  ]);
  const urls = await avatarUrls(env, ids);
  const add = (item: T): T => ({
    ...item,
    author: { ...item.author, avatarUrl: urls.get(item.author.id) ?? null },
    ...(item.replies ? { replies: item.replies.map(add) } : {}),
  });
  return items.map(add);
}
export const placeholders = (count: number) => Array.from({ length: count }, () => "?").join(",");

/**
 * SQL that leaves out authors the viewer blocked or who blocked the viewer (ADR 0018). It uses
 * this module's own copy of blocks; `?` is the viewer, bound twice.
 */
export const NOT_BLOCKED = `author_id NOT IN (
  SELECT blocked_id FROM blocks WHERE blocker_id = ? AND blocking = 1
  UNION SELECT blocker_id FROM blocks WHERE blocked_id = ? AND blocking = 1)`;

/** Everyone the viewer must not see, either way round. */
async function hiddenAuthors(env: Env, me: string): Promise<Set<string>> {
  const { results } = await env.POSTS_DB.prepare(
    `SELECT blocked_id AS id FROM blocks WHERE blocker_id = ?1 AND blocking = 1
     UNION SELECT blocker_id FROM blocks WHERE blocked_id = ?1 AND blocking = 1`,
  )
    .bind(me)
    .all<{ id: string }>();
  return new Set(results.map((row) => row.id));
}

/**
 * Turns a page of rows into posts with a fixed number of queries, whatever the page size:
 * galleries and "did I like these?" in one D1 batch, and the cars' current photos in one call
 * to the garage module.
 */
export async function toPosts(env: Env, rows: PostRow[], me: string): Promise<Post[]> {
  if (rows.length === 0) return [];
  const db = env.POSTS_DB;
  const ids = rows.map((row) => row.id);
  const carIds = rows.flatMap((row) => (row.car_id ? [row.car_id] : []));
  const [[photoResult, likeResult, saveResult], cars, shared] = await Promise.all([
    db.batch([
      db
        .prepare(
          `SELECT post_id, photo_id FROM post_photos WHERE post_id IN (${placeholders(ids.length)})
            ORDER BY post_id, position`,
        )
        .bind(...ids),
      db
        .prepare(
          `SELECT post_id FROM likes WHERE account_id = ? AND post_id IN (${placeholders(ids.length)})`,
        )
        .bind(me, ...ids),
      db
        .prepare(
          `SELECT post_id FROM saved_posts WHERE account_id = ? AND post_id IN (${placeholders(ids.length)})`,
        )
        .bind(me, ...ids),
    ]),
    carsByIds(env, carIds),
    sharedRefs(env, me, rows),
  ]);

  const galleries = new Map<string, string[]>();
  for (const row of (photoResult?.results ?? []) as { post_id: string; photo_id: string }[]) {
    galleries.set(row.post_id, [...(galleries.get(row.post_id) ?? []), photoUrl(row.photo_id)]);
  }
  const liked = new Set(((likeResult?.results ?? []) as { post_id: string }[]).map((row) => row.post_id));
  const saved = new Set(((saveResult?.results ?? []) as { post_id: string }[]).map((row) => row.post_id));
  // Group moderators may delete posts in their groups (ADR 0030), so the apps are told (ADR 0054).
  const moderated = await groupsIModerate(
    env,
    me,
    rows.flatMap((row) => (row.group_id ? [row.group_id] : [])),
  );

  return withAvatars(
    env,
    rows.map((row) => ({
      id: row.id,
      kind: row.kind,
      groupId: row.group_id ?? null,
      question: row.question === 1,
      answerId: row.answer_id ?? null,
      topic: row.topic ?? null,
      author: { id: row.author_id, name: row.author_name },
      body: row.body,
      photoUrls: galleries.get(row.id) ?? [],
      car:
        row.car_id && row.car_title
          ? { id: row.car_id, title: row.car_title, photoUrl: cars.get(row.car_id)?.photoUrl ?? null }
          : null,
      likeCount: row.like_count,
      commentCount: row.comment_count,
      likedByMe: liked.has(row.id),
      savedByMe: saved.has(row.id),
      createdAt: row.created_at,
      editedAt: row.edited_at,
      ...(row.shared_id ? { shared: shared.get(row.id) ?? null } : {}),
      // The same rules updatePost and deletePost check.
      mine: row.author_id === me,
      canEdit: row.author_id === me,
      canDelete: row.author_id === me || (!!row.group_id && moderated.has(row.group_id)),
    })),
  );
}

async function findPostRow(env: Env, id: string): Promise<PostRow> {
  const row = await env.POSTS_DB.prepare(
    `SELECT ${POST_COLUMNS} FROM posts WHERE id = ? AND deleted_at IS NULL AND hidden_at IS NULL`,
  )
    .bind(id)
    .first<PostRow>();
  if (!row) throw ApiError.notFound("No such post");
  return row;
}

/** Only the author may change a post; for anyone else it looks like it does not exist. */
async function findOwnPostRow(env: Env, id: string, me: string): Promise<PostRow> {
  const row = await findPostRow(env, id);
  if (row.author_id !== me) throw ApiError.notFound("No such post");
  return row;
}

/**
 * A post someone may see: not deleted, and its author hasn't blocked them (or been blocked by
 * them). For anyone else it looks like it does not exist, whatever they try (like, comment, read).
 */
async function findVisiblePostRow(env: Env, id: string, me: string): Promise<PostRow> {
  const row = await findPostRow(env, id);
  if ((await hiddenAuthors(env, me)).has(row.author_id)) throw ApiError.notFound("No such post");
  // A post in a private group (or a group you're banned from) doesn't exist for outsiders (ADR 0030).
  if (row.group_id && !(await canReadGroup(env, me, row.group_id))) throw ApiError.notFound("No such post");
  return row;
}

export async function getPost(env: Env, id: string, me: string): Promise<Post> {
  return (await toPosts(env, [await findVisiblePostRow(env, id, me)], me))[0]!;
}

async function page(
  env: Env,
  me: string,
  filter: {
    authorId?: string;
    followedBy?: string;
    cursor?: string;
    limit?: number;
    groupId?: string;
    questions?: { unanswered?: boolean; topic?: string };
    tag?: string;
    savedBy?: string;
  },
): Promise<PostPage> {
  const size = pageSize(filter.limit);
  const where = ["deleted_at IS NULL", "hidden_at IS NULL", NOT_BLOCKED];
  const params: string[] = [me, me];
  // Group posts only show inside their group (and For you for members), never in other lists.
  if (filter.groupId) {
    where.push("group_id = ?");
    params.push(filter.groupId);
  } else {
    where.push("group_id IS NULL");
  }
  if (filter.questions) {
    where.push("question = 1");
    if (filter.questions.unanswered) where.push("answer_id IS NULL");
    if (filter.questions.topic) {
      where.push("topic = ? COLLATE NOCASE");
      params.push(filter.questions.topic);
    }
  }
  if (filter.savedBy) {
    where.push("id IN (SELECT post_id FROM saved_posts WHERE account_id = ?)");
    params.push(filter.savedBy);
  }
  if (filter.tag) {
    where.push("id IN (SELECT post_id FROM post_tags WHERE tag = ?)");
    params.push(filter.tag);
  }
  if (filter.authorId) {
    where.push("author_id = ?");
    params.push(filter.authorId);
  }
  if (filter.followedBy) {
    // People I follow, plus my own posts.
    where.push(
      "(author_id = ? OR author_id IN (SELECT followee_id FROM followings WHERE follower_id = ? AND following = 1))",
    );
    params.push(filter.followedBy, filter.followedBy);
  }
  const after = decodeCursor(filter.cursor);
  if (after) {
    where.push("(created_at < ? OR (created_at = ? AND id < ?))");
    params.push(after.createdAt, after.createdAt, after.id);
  }
  const { results } = await env.POSTS_DB.prepare(
    `SELECT ${POST_COLUMNS} FROM posts WHERE ${where.join(" AND ")}
      ORDER BY created_at DESC, id DESC LIMIT ?`,
  )
    .bind(...params, size + 1)
    .all<PostRow>();
  const rows = results.slice(0, size);
  const last = rows.at(-1);
  return {
    items: await toPosts(env, rows, me),
    nextCursor: results.length > size && last ? encodeCursor(last) : null,
  };
}

/** Newest posts: from everyone, or only from people I follow (and me). */
export function feed(
  env: Env,
  me: string,
  cursor?: string,
  scope: "everyone" | "following" = "everyone",
  limit?: number,
): Promise<PostPage> {
  return page(env, me, { cursor, followedBy: scope === "following" ? me : undefined, limit });
}

/**
 * Keeps the posts module's copy of follows up to date. Out-of-order events are safe: a change only
 * applies if it is newer than what is stored, and the event marker is written in the same batch.
 */
export async function applyPersonFollowed(env: Env, event: PersonFollowed): Promise<void> {
  const db = env.POSTS_DB;
  await db.batch([
    db
      .prepare("INSERT INTO processed_events (event_id, processed_at) VALUES (?, ?) ON CONFLICT DO NOTHING")
      .bind(event.id, nowIso()),
    db
      .prepare(
        `INSERT INTO followings (follower_id, followee_id, following, changed_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (follower_id, followee_id) DO UPDATE SET following = excluded.following, changed_at = excluded.changed_at
         WHERE excluded.changed_at > followings.changed_at`,
      )
      .bind(event.data.followerId, event.data.followeeId, event.data.following ? 1 : 0, event.occurredAt),
  ]);
}

/** Keeps the posts module's copy of blocks up to date; out-of-order events are safe. */
export async function applyPersonBlocked(env: Env, event: PersonBlocked): Promise<void> {
  const db = env.POSTS_DB;
  await db.batch([
    db
      .prepare("INSERT INTO processed_events (event_id, processed_at) VALUES (?, ?) ON CONFLICT DO NOTHING")
      .bind(event.id, nowIso()),
    db
      .prepare(
        `INSERT INTO blocks (blocker_id, blocked_id, blocking, changed_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (blocker_id, blocked_id) DO UPDATE SET blocking = excluded.blocking, changed_at = excluded.changed_at
         WHERE excluded.changed_at > blocks.changed_at`,
      )
      .bind(event.data.blockerId, event.data.blockedId, event.data.blocking ? 1 : 0, event.occurredAt),
  ]);
}

export function postsBy(
  env: Env,
  authorId: string,
  me: string,
  cursor?: string,
  limit?: number,
): Promise<PostPage> {
  return page(env, me, { authorId, cursor, limit });
}

export async function createPost(
  env: Env,
  photos: PhotoStore,
  caller: Caller,
  input: PostInput,
  files: { bytes: ArrayBuffer; type: PhotoType }[],
): Promise<{ post: Post; eventId: string }> {
  const db = env.POSTS_DB;
  if (files.length > MAX_POST_PHOTOS) throw ApiError.validation({ photos: "post.photos.full" });
  if (!input.body && files.length === 0) throw ApiError.validation({ body: "post.empty" });
  // A question needs words: a photo alone can't be asked about clearly.
  if (input.question && (input.body ?? "").trim().length < 10)
    throw ApiError.validation({ body: "post.question.short" });

  if (input.groupId) await assertCanPost(env, caller.accountId, input.groupId);
  let car: { id: string; title: string } | null = null;
  if (input.carId) {
    const found = (await carsByIds(env, [input.carId])).get(input.carId);
    if (!found || found.ownerId !== caller.accountId) {
      throw ApiError.validation({ carId: "post.car.notYours" });
    }
    car = { id: found.id, title: `${found.year} ${found.make} ${found.model}` };
  }

  const photoIds = await Promise.all(files.map((file) => photos.put(file.bytes, file.type)));
  const now = nowIso();
  const postId = newId();
  const event: PostCreated = {
    id: newId(),
    type: "post.created",
    version: 1,
    occurredAt: now,
    data: {
      postId,
      authorId: caller.accountId,
      kind: "post",
      carId: car?.id ?? null,
      photoCount: photoIds.length,
    },
  };
  try {
    // The post, its gallery and its event are saved together or not at all.
    await db.batch([
      db
        .prepare(
          `INSERT INTO posts (id, kind, author_id, author_name, body, car_id, car_title, created_at, updated_at, group_id, question, topic)
           VALUES (?, 'post', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          postId,
          caller.accountId,
          caller.displayName,
          input.body ?? null,
          car?.id ?? null,
          car?.title ?? null,
          now,
          now,
          input.groupId ?? null,
          input.question ? 1 : 0,
          input.question ? input.topic?.trim() || car?.title.split(" ")[1] || null : null,
        ),
      ...photoIds.map((photoId, position) =>
        db
          .prepare("INSERT INTO post_photos (post_id, photo_id, position) VALUES (?, ?, ?)")
          .bind(postId, photoId, position),
      ),
      ...(input.groupId ? [] : tagRows(db, postId, caller.accountId, input.body, now)),
      outboxInsert(db, event),
    ]);
  } catch (error) {
    await Promise.all(photoIds.map((photoId) => photos.delete(photoId)));
    throw error;
  }
  return { post: await getPost(env, postId, caller.accountId), eventId: event.id };
}

export async function updatePost(env: Env, me: string, id: string, body: string): Promise<Post> {
  const db = env.POSTS_DB;
  const row = await findOwnPostRow(env, id, me);
  if (!body && row.kind === "post") {
    const count = await db
      .prepare("SELECT COUNT(*) AS n FROM post_photos WHERE post_id = ?")
      .bind(id)
      .first<{ n: number }>();
    if ((count?.n ?? 0) === 0) throw ApiError.validation({ body: "post.empty" });
  }
  const now = nowIso();
  await db.batch([
    db
      .prepare("UPDATE posts SET body = ?, edited_at = ?, updated_at = ? WHERE id = ?")
      .bind(body || null, now, now, id),
    db.prepare("DELETE FROM post_tags WHERE post_id = ?").bind(id),
    // Keeps the post's first time, so editing doesn't push old posts up the trending list.
    ...(row.group_id ? [] : tagRows(db, id, row.author_id, body, row.created_at)),
    outboxInsert(db, searchChanged("post", id)),
  ]);
  return getPost(env, id, me);
}

/** Soft delete: the post disappears everywhere at once; its photos are removed from storage. */
export async function deletePost(
  env: Env,
  photos: PhotoStore,
  me: string,
  id: string,
  asAdmin = false,
): Promise<void> {
  const db = env.POSTS_DB;
  // The author, or a moderator of the group it's in (ADR 0030).
  const row = await findPostRow(env, id);
  const groupMod = row.group_id ? await isGroupModerator(env, me, row.group_id) : false;
  // Admins remove reported posts (ADR 0031).
  if (row.author_id !== me && !groupMod && !asAdmin) throw ApiError.notFound("No such post");
  const now = nowIso();
  const [gallery] = await db.batch<{ photo_id: string }>([
    db.prepare("DELETE FROM post_photos WHERE post_id = ? RETURNING photo_id").bind(id),
    db.prepare("UPDATE posts SET deleted_at = ?, updated_at = ? WHERE id = ?").bind(now, now, id),
    db.prepare("DELETE FROM post_tags WHERE post_id = ?").bind(id),
    outboxInsert(db, searchChanged("post", id)),
  ]);
  await Promise.all((gallery?.results ?? []).map((row) => photos.delete(row.photo_id)));
}

// ---------------------------------------------------------------- likes

/**
 * Like or unlike. Both are idempotent: liking twice keeps one like. The count on the post is
 * recounted in the same transaction, so it can never drift from the likes table.
 */
export async function setLike(
  env: Env,
  caller: Caller,
  postId: string,
  liked: boolean,
): Promise<{ state: LikeState; eventId?: string }> {
  const db = env.POSTS_DB;
  const me = caller.accountId;
  const post = await findVisiblePostRow(env, postId, me);
  // Tell the author about a new like (not a repeat tap, not their own post).
  const already = await db
    .prepare("SELECT 1 FROM likes WHERE post_id = ? AND account_id = ?")
    .bind(postId, me)
    .first();
  const event: PostLiked | null =
    liked && !already && post.author_id !== me
      ? {
          id: newId(),
          type: "post.liked",
          version: 1,
          occurredAt: nowIso(),
          data: { postId, postAuthorId: post.author_id, likerId: me, likerName: caller.displayName },
        }
      : null;
  const change = liked
    ? db
        .prepare(
          "INSERT INTO likes (post_id, account_id, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING",
        )
        .bind(postId, me, nowIso())
    : db.prepare("DELETE FROM likes WHERE post_id = ? AND account_id = ?").bind(postId, me);
  const [, counted] = await db.batch<{ like_count: number }>([
    change,
    bumpCount(db, "posts", "like_count", postId, liked ? 1 : -1),
    ...(event ? [outboxInsert(db, event)] : []),
  ]);
  return { state: { likeCount: counted?.results[0]?.like_count ?? 0, likedByMe: liked }, eventId: event?.id };
}

// ---------------------------------------------------------------- comments

const toComment = (
  row: CommentRow,
  me: string,
  post: { author_id: string; pinned_comment_id: string | null; answer_id?: string | null },
  liked: Set<string>,
  replies: PostComment[] = [],
): PostComment => ({
  id: row.id,
  postId: row.post_id,
  parentId: row.parent_id,
  author: { id: row.author_id, name: row.author_name },
  body: row.body,
  createdAt: row.created_at,
  editedAt: row.edited_at,
  likeCount: row.like_count,
  likedByMe: liked.has(row.id),
  pinned: post.pinned_comment_id === row.id,
  best: !!post.answer_id && post.answer_id === row.id,
  gif: storedGif(row.gif ?? null),
  canEdit: row.author_id === me,
  canDelete: row.author_id === me || post.author_id === me,
  replies,
});

/**
 * Moves a counter by the rows the statement just before it changed (SQLite's changes()), in the
 * same batch. A repeat like or an already-deleted comment changes 0 rows, so the count stays
 * right without counting every like on a popular post again. Must come straight after that
 * statement in the batch.
 */
const bumpCount = (db: D1Database, table: "posts" | "comments", column: string, id: string, sign: 1 | -1) =>
  db
    .prepare(
      `UPDATE ${table} SET ${column} = MAX(0, ${column} + ?2 * changes()) WHERE id = ?1 RETURNING ${column}`,
    )
    .bind(id, sign);

async function findComment(env: Env, postId: string, commentId: string): Promise<CommentRow> {
  const row = await env.POSTS_DB.prepare(
    `SELECT ${COMMENT_COLUMNS} FROM comments WHERE id = ? AND post_id = ? AND deleted_at IS NULL`,
  )
    .bind(commentId, postId)
    .first<CommentRow>();
  if (!row) throw ApiError.notFound("No such comment");
  return row;
}

/**
 * Top-level comments oldest first, so a conversation reads top to bottom, each with its replies.
 * The pinned comment comes first. A fixed number of queries per page: the page, its replies, and
 * "which of these did I like".
 */
export async function listComments(
  env: Env,
  me: string,
  postId: string,
  cursor?: string,
): Promise<CommentPage> {
  const db = env.POSTS_DB;
  const post = await findVisiblePostRow(env, postId, me);
  const after = decodeCursor(cursor);
  const { results } = await db
    .prepare(
      `SELECT ${COMMENT_COLUMNS} FROM comments
        WHERE post_id = ? AND parent_id IS NULL AND deleted_at IS NULL
          ${after ? "AND (created_at > ? OR (created_at = ? AND id > ?))" : ""}
        ORDER BY created_at, id LIMIT ?`,
    )
    .bind(postId, ...(after ? [after.createdAt, after.createdAt, after.id] : []), COMMENT_PAGE_SIZE + 1)
    .all<CommentRow>();
  let rows = results.slice(0, COMMENT_PAGE_SIZE);
  const last = rows.at(-1);
  // The pinned comment always shows first, on the first page only.
  if (!after && post.pinned_comment_id) {
    const pinned =
      rows.find((row) => row.id === post.pinned_comment_id) ??
      (await db
        .prepare(`SELECT ${COMMENT_COLUMNS} FROM comments WHERE id = ? AND deleted_at IS NULL`)
        .bind(post.pinned_comment_id)
        .first<CommentRow>());
    if (pinned) rows = [pinned, ...rows.filter((row) => row.id !== pinned.id)];
  } else if (post.pinned_comment_id) {
    rows = rows.filter((row) => row.id !== post.pinned_comment_id);
  }

  const hidden = await hiddenAuthors(env, me);
  rows = rows.filter((row) => !hidden.has(row.author_id));
  const ids = rows.map((row) => row.id);
  let replies: CommentRow[] = [];
  let liked = new Set<string>();
  if (ids.length > 0) {
    const [replyResult] = await db.batch([
      db
        .prepare(
          `SELECT ${COMMENT_COLUMNS} FROM comments
            WHERE parent_id IN (${placeholders(ids.length)}) AND deleted_at IS NULL
            ORDER BY created_at, id LIMIT 500`,
        )
        .bind(...ids),
    ]);
    replies = ((replyResult?.results ?? []) as CommentRow[]).filter((reply) => !hidden.has(reply.author_id));
    const all = [...ids, ...replies.map((reply) => reply.id)];
    const { results: likes } = await db
      .prepare(
        `SELECT comment_id FROM comment_likes WHERE account_id = ? AND comment_id IN (${placeholders(all.length)})`,
      )
      .bind(me, ...all)
      .all<{ comment_id: string }>();
    liked = new Set(likes.map((like) => like.comment_id));
  }
  const repliesOf = new Map<string, PostComment[]>();
  for (const reply of replies) {
    repliesOf.set(reply.parent_id!, [
      ...(repliesOf.get(reply.parent_id!) ?? []),
      toComment(reply, me, post, liked),
    ]);
  }
  return {
    canPin: post.author_id === me,
    items: await withAvatars(
      env,
      rows.map((row) => toComment(row, me, post, liked, repliesOf.get(row.id) ?? [])),
    ),
    nextCursor: results.length > COMMENT_PAGE_SIZE && last ? encodeCursor(last) : null,
  };
}

export async function addComment(
  env: Env,
  caller: Caller,
  postId: string,
  input: { body: string; parentId?: string; mentions?: string[] },
  gif: { id: string; w: number; h: number } | null = null,
): Promise<{ comment: PostComment; eventId?: string }> {
  if (!input.body.trim() && !gif) throw ApiError.validation({ body: "comment.required" });
  const db = env.POSTS_DB;
  const post = await findPostRow(env, postId);
  const hidden = await hiddenAuthors(env, caller.accountId);
  // Blocked either way: their posts look gone, and their comments can't be answered.
  if (hidden.has(post.author_id)) throw ApiError.notFound("No such post");
  let parent: CommentRow | null = null;
  if (input.parentId) {
    parent = await findComment(env, postId, input.parentId).catch(() => null);
    // One level of replies: answering a reply answers its top-level comment.
    if (parent?.parent_id) parent = await findComment(env, postId, parent.parent_id).catch(() => null);
    if (!parent) throw ApiError.validation({ parentId: "comment.parent" });
    if (hidden.has(parent.author_id)) throw ApiError.blocked();
  }
  const row: CommentRow = {
    id: newId(),
    post_id: postId,
    parent_id: parent?.id ?? null,
    author_id: caller.accountId,
    author_name: caller.displayName,
    body: input.body,
    created_at: nowIso(),
    edited_at: null,
    like_count: 0,
    gif: gif ? JSON.stringify(gif) : null,
  };
  const mentions = [...new Set(input.mentions ?? [])].filter((id) => id !== caller.accountId);
  const event: CommentAdded = {
    id: newId(),
    type: "comment.added",
    version: 1,
    occurredAt: row.created_at,
    data: {
      postId,
      postAuthorId: post.author_id,
      commentId: row.id,
      commenterId: caller.accountId,
      commenterName: caller.displayName,
      snippet: input.body.slice(0, 120) || "GIF",
      parentAuthorId: parent?.author_id,
      mentionIds: mentions,
    },
  };
  // Only worth an event when someone else is told about it.
  const tellsSomeone =
    post.author_id !== caller.accountId ||
    (parent && parent.author_id !== caller.accountId) ||
    mentions.length > 0;
  await db.batch([
    db
      .prepare(
        `INSERT INTO comments (id, post_id, parent_id, author_id, author_name, body, created_at, gif)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        row.id,
        row.post_id,
        row.parent_id,
        row.author_id,
        row.author_name,
        row.body,
        row.created_at,
        row.gif ?? null,
      ),
    bumpCount(db, "posts", "comment_count", postId, 1),
    ...(tellsSomeone ? [outboxInsert(db, event)] : []),
  ]);
  return {
    comment: (await withAvatars(env, [toComment(row, caller.accountId, post, new Set())]))[0]!,
    eventId: tellsSomeone ? event.id : undefined,
  };
}

/** Only the writer may change their comment. */
export async function editComment(
  env: Env,
  me: string,
  postId: string,
  commentId: string,
  body: string,
): Promise<PostComment> {
  const post = await findPostRow(env, postId);
  const comment = await findComment(env, postId, commentId);
  if (comment.author_id !== me) throw ApiError.notFound("No such comment");
  const editedAt = nowIso();
  await env.POSTS_DB.prepare("UPDATE comments SET body = ?, edited_at = ? WHERE id = ?")
    .bind(body, editedAt, commentId)
    .run();
  return toComment({ ...comment, body, edited_at: editedAt }, me, post, new Set());
}

/** The writer or the post's author may delete. Replies go with their comment. */
export async function deleteComment(
  env: Env,
  me: string,
  postId: string,
  commentId: string,
  asAdmin = false,
): Promise<void> {
  const db = env.POSTS_DB;
  const post = await findPostRow(env, postId);
  const comment = await findComment(env, postId, commentId);
  const groupMod = post.group_id ? await isGroupModerator(env, me, post.group_id) : false;
  if (comment.author_id !== me && post.author_id !== me && !groupMod && !asAdmin)
    throw ApiError.notFound("No such comment");
  const now = nowIso();
  await db.batch([
    db
      .prepare("UPDATE comments SET deleted_at = ?1 WHERE (id = ?2 OR parent_id = ?2) AND deleted_at IS NULL")
      .bind(now, commentId),
    // Straight after the delete: it removes the comment and its replies from the count.
    bumpCount(db, "posts", "comment_count", postId, -1),
    db
      .prepare("UPDATE posts SET pinned_comment_id = NULL WHERE id = ? AND pinned_comment_id = ?")
      .bind(postId, commentId),
    db.prepare("UPDATE posts SET answer_id = NULL WHERE id = ? AND answer_id = ?").bind(postId, commentId),
  ]);
}

/** Like or unlike a comment; the count is recounted in the same batch. */
export async function setCommentLike(
  env: Env,
  me: string,
  postId: string,
  commentId: string,
  liked: boolean,
): Promise<{ likeCount: number; likedByMe: boolean }> {
  const db = env.POSTS_DB;
  await findVisiblePostRow(env, postId, me);
  await findComment(env, postId, commentId);
  const [, counted] = await db.batch<{ like_count: number }>([
    liked
      ? db
          .prepare(
            "INSERT INTO comment_likes (comment_id, account_id, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING",
          )
          .bind(commentId, me, nowIso())
      : db.prepare("DELETE FROM comment_likes WHERE comment_id = ? AND account_id = ?").bind(commentId, me),
    bumpCount(db, "comments", "like_count", commentId, liked ? 1 : -1),
  ]);
  return { likeCount: counted?.results[0]?.like_count ?? 0, likedByMe: liked };
}

/** The post's author pins one top-level comment (or unpins with null). */
export async function pinComment(
  env: Env,
  me: string,
  postId: string,
  commentId: string | null,
): Promise<void> {
  const post = await findPostRow(env, postId);
  if (post.author_id !== me) throw ApiError.notFound("No such post");
  if (commentId) {
    const comment = await findComment(env, postId, commentId);
    if (comment.parent_id) throw ApiError.validation({ commentId: "comment.parent" });
  }
  await env.POSTS_DB.prepare("UPDATE posts SET pinned_comment_id = ? WHERE id = ?")
    .bind(commentId, postId)
    .run();
}

// ---------------------------------------------------------------- events

/**
 * car.added → an automatic "added a car to their garage" post, exactly once.
 * The event id goes into processed_events in the same transaction as the post and its own
 * post.created event; a second delivery hits the unique key and the whole batch rolls back.
 * Returns the id of the post.created event to relay, or null when nothing was done.
 */
export async function applyCarAdded(env: Env, event: CarAdded): Promise<string | null> {
  const db = env.POSTS_DB;
  const seen = await db
    .prepare("SELECT 1 AS seen FROM processed_events WHERE event_id = ?")
    .bind(event.id)
    .first();
  if (seen) return null;

  const now = nowIso();
  const postId = newId();
  const { carId, ownerId, make, model, year, ownerName } = event.data;
  const created: PostCreated = {
    id: newId(),
    type: "post.created",
    version: 1,
    occurredAt: now,
    data: { postId, authorId: ownerId, kind: "car_added", carId, photoCount: 0 },
  };
  try {
    await db.batch([
      db.prepare("INSERT INTO processed_events (event_id, processed_at) VALUES (?, ?)").bind(event.id, now),
      db
        .prepare(
          `INSERT INTO posts (id, kind, author_id, author_name, body, car_id, car_title, source_event_id,
                              created_at, updated_at)
           VALUES (?, 'car_added', ?, ?, NULL, ?, ?, ?, ?, ?)`,
        )
        .bind(
          postId,
          ownerId,
          ownerName ?? "",
          carId,
          `${year} ${make} ${model}`,
          event.id,
          event.occurredAt,
          now,
        ),
      outboxInsert(db, created),
    ]);
  } catch (error) {
    // Another delivery of the same event got there first; nothing was saved twice.
    if (String(error).includes("UNIQUE")) return null;
    throw error;
  }
  return created.id;
}

// ---------------------------------------------------------------- search (ADR 0017)

/** Posts by id for search results, in the given order; deleted ones are skipped. */
export async function postsByIds(env: Env, ids: string[], me: string): Promise<Post[]> {
  if (ids.length === 0) return [];
  const { results } = await env.POSTS_DB.prepare(
    `SELECT ${POST_COLUMNS} FROM posts WHERE deleted_at IS NULL AND hidden_at IS NULL AND group_id IS NULL AND ${NOT_BLOCKED} AND id IN (${placeholders(ids.length)})`,
  )
    .bind(me, me, ...ids)
    .all<PostRow>();
  const byId = new Map(results.map((row) => [row.id, row]));
  return toPosts(
    env,
    ids.flatMap((id) => byId.get(id) ?? []),
    me,
  );
}

type SearchRow = Pick<PostRow, "id" | "body" | "car_title" | "like_count" | "created_at">;
const toSearchDoc = (row: SearchRow): SearchDoc => ({
  kind: "post",
  id: row.id,
  text: [row.body, row.car_title].filter(Boolean).join("\n"),
  boost: row.like_count,
  createdAt: row.created_at,
});

/** What search keeps for one post, or null when it is gone. */
export async function postSearchDoc(env: Env, id: string): Promise<SearchDoc | null> {
  const row = await env.POSTS_DB.prepare(
    "SELECT id, body, car_title, like_count, created_at FROM posts WHERE id = ? AND deleted_at IS NULL AND hidden_at IS NULL AND group_id IS NULL",
  )
    .bind(id)
    .first<SearchRow>();
  return row ? toSearchDoc(row) : null;
}

/** A page of posts for the first fill of the search index, oldest first. */
export async function postSearchDocs(env: Env, after: string | null, limit: number) {
  const { results } = await env.POSTS_DB.prepare(
    `SELECT id, body, car_title, like_count, created_at FROM posts
      WHERE deleted_at IS NULL AND hidden_at IS NULL AND group_id IS NULL AND (?1 IS NULL OR created_at || '|' || id > ?1)
      ORDER BY created_at, id LIMIT ?2`,
  )
    .bind(after, limit)
    .all<SearchRow>();
  const last = results.at(-1);
  return { docs: results.map(toSearchDoc), cursor: last ? `${last.created_at}|${last.id}` : after };
}

/** For learning tastes: which of these posts exist (not deleted), with their author and car. */
export async function postFacts(
  env: Env,
  ids: string[],
): Promise<Map<string, { authorId: string; carId: string | null }>> {
  const unique = [...new Set(ids)].slice(0, 100);
  if (unique.length === 0) return new Map();
  const { results } = await env.POSTS_DB.prepare(
    `SELECT id, author_id, car_id FROM posts WHERE deleted_at IS NULL AND id IN (${placeholders(unique.length)})`,
  )
    .bind(...unique)
    .all<{ id: string; author_id: string; car_id: string | null }>();
  return new Map(results.map((row) => [row.id, { authorId: row.author_id, carId: row.car_id }]));
}

/** Remembers which posts someone saw and for how long; seen posts rank lower in For you. */
export async function recordViews(env: Env, me: string, views: { postId: string; ms: number }[]) {
  if (views.length === 0) return;
  const db = env.POSTS_DB;
  const now = new Date().toISOString();
  await db.batch(
    views.map((view) =>
      db
        .prepare(
          `INSERT INTO post_views (account_id, post_id, ms, seen_at) VALUES (?, ?, ?, ?)
           ON CONFLICT (account_id, post_id) DO UPDATE SET ms = MIN(post_views.ms + excluded.ms, 3600000),
             seen_at = excluded.seen_at`,
        )
        .bind(me, view.postId, view.ms, now),
    ),
  );
}

/** Forgets which posts someone saw (Reset on Your interests). */
export async function forgetViews(env: Env, me: string): Promise<void> {
  await env.POSTS_DB.prepare("DELETE FROM post_views WHERE account_id = ?").bind(me).run();
}

/** A group's posts, newest first, for people who may read the group (ADR 0030). */
export async function groupPosts(env: Env, me: string, groupId: string, cursor?: string): Promise<PostPage> {
  if (!(await canReadGroup(env, me, groupId))) throw ApiError.notFound("No such group");
  return page(env, me, { groupId, cursor, limit: 10 });
}

/** Questions from everyone (not in groups), newest first; optionally unanswered, or one car make. */
export function questions(
  env: Env,
  me: string,
  options: { cursor?: string; unanswered?: boolean; topic?: string },
): Promise<PostPage> {
  return page(env, me, {
    cursor: options.cursor,
    limit: 10,
    questions: { unanswered: options.unanswered, topic: options.topic },
  });
}

/**
 * The person who asked marks one top-level answer as best (or clears it). It is also pinned, so
 * it shows first. Returns the answer's author, to tell them (ADR 0033).
 */
export async function markAnswer(
  env: Env,
  me: string,
  postId: string,
  commentId: string | null,
): Promise<string | null> {
  const post = await findPostRow(env, postId);
  if (post.author_id !== me || post.question !== 1) throw ApiError.notFound("No such question");
  const db = env.POSTS_DB;
  if (!commentId) {
    await db
      .prepare(
        "UPDATE posts SET answer_id = NULL, pinned_comment_id = CASE WHEN pinned_comment_id = answer_id THEN NULL ELSE pinned_comment_id END WHERE id = ?",
      )
      .bind(postId)
      .run();
    return null;
  }
  const comment = await findComment(env, postId, commentId);
  if (comment.parent_id) throw ApiError.validation({ commentId: "comment.parent" });
  if (comment.author_id === me) throw ApiError.validation({ commentId: "answer.own" });
  await db
    .prepare("UPDATE posts SET answer_id = ?, pinned_comment_id = ? WHERE id = ?")
    .bind(commentId, commentId, postId)
    .run();
  return comment.author_id;
}

// ---------------------------------------------------------------- hashtags (ADR 0038)

/** Rows for a public post's tags; group posts get none, so their tags stay in the group. */
function tagRows(
  db: D1Database,
  postId: string,
  authorId: string,
  body: string | null | undefined,
  at: string,
) {
  return extractTags(body).map((tag) =>
    db
      .prepare(
        "INSERT INTO post_tags (post_id, tag, author_id, created_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING",
      )
      .bind(postId, tag, authorId, at),
  );
}

/** Public posts with a tag, newest first (blocked people hidden, like every list). */
export function postsWithTag(
  env: Env,
  me: string,
  tag: string,
  cursor?: string,
  limit?: number,
): Promise<PostPage> {
  return page(env, me, { tag, cursor, limit });
}

const DAY_MS = 86_400_000;
/** A tag trends only when at least this many different people used it, so one person can't push it. */
export const TREND_MIN_PEOPLE = 2;

/**
 * Trending tags: the last 7 days, ranked by different people, with the last 24 hours counting
 * three times as much, so new topics rise and old ones fade. Counting people, not posts, means
 * one person posting a tag many times moves it by one.
 */
export async function trendingTags(env: Env, limit = 10): Promise<TrendingTag[]> {
  const now = Date.now();
  const week = new Date(now - 7 * DAY_MS).toISOString();
  const day = new Date(now - DAY_MS).toISOString();
  const { results } = await env.POSTS_DB.prepare(
    `SELECT tag, COUNT(*) AS posts, COUNT(DISTINCT author_id) AS people,
            COUNT(DISTINCT CASE WHEN created_at >= ? THEN author_id END) AS today
       FROM post_tags WHERE created_at >= ?
      GROUP BY tag HAVING people >= ?
      ORDER BY (people + 3 * today) DESC, posts DESC, tag
      LIMIT ?`,
  )
    .bind(day, week, TREND_MIN_PEOPLE, Math.min(Math.max(limit, 1), 30))
    .all<{ tag: string; posts: number; people: number }>();
  return results.map(({ tag, posts, people }) => ({ tag, posts, people }));
}

// ---------------------------------------------------------------- saved (bookmarks)

/** Save or unsave a post I can see. Private: nobody is told, nothing is counted. */
export async function setSaved(
  env: Env,
  me: string,
  postId: string,
  saved: boolean,
): Promise<{ savedByMe: boolean }> {
  await findVisiblePostRow(env, postId, me);
  await (
    saved
      ? env.POSTS_DB.prepare(
          "INSERT INTO saved_posts (account_id, post_id, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING",
        ).bind(me, postId, nowIso())
      : env.POSTS_DB.prepare("DELETE FROM saved_posts WHERE account_id = ? AND post_id = ?").bind(me, postId)
  ).run();
  return { savedByMe: saved };
}

/** My saved posts that I can still see, newest first. */
export function savedPosts(env: Env, me: string, cursor?: string, limit?: number): Promise<PostPage> {
  return page(env, me, { savedBy: me, cursor, limit });
}
