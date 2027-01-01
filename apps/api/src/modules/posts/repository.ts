import type { PostKind } from "@revo/contracts";
import type { Env } from "../../env";
import type { PostCreated, PostLiked, RevoEvent } from "../../events";
import { outboxInsert } from "../../lib/outbox";

/**
 * SQL for the posts module (repository layer). Only reads and writes rows: no rules here. The
 * service decides what to ask for (windows, weights, filters) and what the rows mean.
 */

/** Posts of people who blocked me or whom I blocked; `?` is the viewer, bound twice. */
const NOT_BLOCKED_P = `p.author_id NOT IN (
  SELECT blocked_id FROM blocks WHERE blocker_id = ? AND blocking = 1
  UNION SELECT blocker_id FROM blocks WHERE blocked_id = ? AND blocking = 1)`;

export interface ExploreRow {
  id: string;
  like_count: number;
  score: number;
  photo_id: string;
  photo_count: number;
}

export interface ExploreQueryArgs {
  viewer: string;
  /** Posts made in [since, asOf]; asOf stays the same for every page of one scroll. */
  since: string;
  asOf: string;
  /** Score = (base + likes × likeWeight + comments × commentWeight) / (age in hours + ageOffsetHours). */
  weights: { base: number; like: number; comment: number; ageOffsetHours: number };
  /** The score is multiplied by this when the viewer doesn't follow the author. */
  notFollowedBoost: number;
  /**
   * Only posts in this topic: its id is in posts.topic_ids (saved when the post is made or edited,
   * ADR 0060), or the post has one of these tags (so posts with no topics saved yet still match by
   * their tags). No text is matched here, so the query stays fast and binds few values.
   */
  topic?: { id: string; tags: string[] };
  /** Keyset: rows strictly after this (score, id), in score DESC, id DESC order. */
  after?: { score: number; id: string };
  limit: number;
}

/**
 * Public posts with at least one photo, scored and ordered, one page. Uses idx_posts_feed for the
 * time window and idx_post_tags_tag for tags; the first photo and photo count are read for the
 * page's rows only.
 */
export async function exploreRows(env: Env, args: ExploreQueryArgs): Promise<ExploreRow[]> {
  const where = [
    "p.deleted_at IS NULL",
    "p.hidden_at IS NULL",
    "p.group_id IS NULL",
    "p.created_at >= ?",
    "p.created_at <= ?",
    "p.author_id <> ?",
    "EXISTS (SELECT 1 FROM post_photos ph WHERE ph.post_id = p.id)",
    NOT_BLOCKED_P,
  ];
  const params: (string | number)[] = [args.since, args.asOf, args.viewer, args.viewer, args.viewer];
  if (args.topic) {
    where.push(`(p.id IN (SELECT post_id FROM post_tags WHERE tag IN (SELECT value FROM json_each(?)))
      OR p.topic_ids LIKE ?)`);
    params.push(JSON.stringify(args.topic.tags), `% ${args.topic.id} %`);
  }
  const { base, like, comment, ageOffsetHours } = args.weights;
  const after = args.after ? "WHERE r.score < ? OR (r.score = ? AND r.id < ?)" : "";
  const afterParams = args.after ? [args.after.score, args.after.score, args.after.id] : [];
  const { results } = await env.POSTS_DB.prepare(
    `WITH ranked AS (
       SELECT p.id, p.like_count,
              (? + p.like_count * ? + p.comment_count * ?) * 1.0
                / ((julianday(?) - julianday(p.created_at)) * 24.0 + ?)
                * (CASE WHEN p.author_id IN (SELECT followee_id FROM followings
                                              WHERE follower_id = ? AND following = 1)
                        THEN 1.0 ELSE ? END) AS score
         FROM posts p
        WHERE ${where.join(" AND ")})
     SELECT r.id, r.like_count, r.score,
            (SELECT photo_id FROM post_photos WHERE post_id = r.id ORDER BY position LIMIT 1) AS photo_id,
            (SELECT COUNT(*) FROM post_photos WHERE post_id = r.id) AS photo_count
       FROM ranked r ${after}
      ORDER BY r.score DESC, r.id DESC
      LIMIT ?`,
  )
    .bind(
      base,
      like,
      comment,
      args.asOf,
      ageOffsetHours,
      args.viewer,
      args.notFollowedBoost,
      ...params,
      ...afterParams,
      args.limit,
    )
    .all<ExploreRow>();
  return results;
}

/**
 * Live posts made since `since` with no topics saved (newest first), then ones with topics from
 * one of `olderVersions`. Each half seeks idx_posts_topics_todo by version and by
 * created_at >= since, so posts older than `since` are never read and when nothing waits it reads
 * nothing. The older versions come as one JSON list (one bound value).
 */
export async function postsWithOldTopics(
  env: Env,
  query: { olderVersions: number[]; since: string; limit: number },
) {
  const { results } = await env.POSTS_DB.prepare(
    `SELECT * FROM (SELECT id, body, car_title FROM posts
                     WHERE deleted_at IS NULL AND topics_version IS NULL AND created_at >= ?3
                     ORDER BY created_at DESC LIMIT ?1)
     UNION ALL
     SELECT * FROM (SELECT id, body, car_title FROM posts
                     WHERE deleted_at IS NULL AND created_at >= ?3
                       AND topics_version IN (SELECT value FROM json_each(?2))
                     ORDER BY topics_version, created_at DESC LIMIT ?1)
     LIMIT ?1`,
  )
    .bind(query.limit, JSON.stringify(query.olderVersions), query.since)
    .all<{ id: string; body: string | null; car_title: string | null }>();
  return results;
}

/**
 * Saves topics in one batch. A row that already has topics from these rules or newer ones (an
 * edit saved meanwhile) is left alone, and so is a deleted one (an account erased meanwhile:
 * its topics stay cleared with its text).
 */
export async function saveTopics(
  env: Env,
  rows: { id: string; topicIds: string; version: number }[],
): Promise<void> {
  const db = env.POSTS_DB;
  await db.batch(
    rows.map((row) =>
      db
        .prepare(
          `UPDATE posts SET topic_ids = ?, topics_version = ?
            WHERE id = ? AND deleted_at IS NULL AND (topics_version IS NULL OR topics_version < ?)`,
        )
        .bind(row.topicIds, row.version, row.id, row.version),
    ),
  );
}

// ---------------------------------------------------------------- posts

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

export interface CommentRow {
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

export const placeholders = (count: number) => Array.from({ length: count }, () => "?").join(",");

/**
 * SQL that leaves out authors the viewer blocked or who blocked the viewer (ADR 0018). It uses
 * this module's own copy of blocks; `?` is the viewer, bound twice.
 */
export const NOT_BLOCKED = `author_id NOT IN (
  SELECT blocked_id FROM blocks WHERE blocker_id = ? AND blocking = 1
  UNION SELECT blocker_id FROM blocks WHERE blocked_id = ? AND blocking = 1)`;

/** Everyone `me` blocked or was blocked by, from this module's copy of blocks. */
export async function hiddenAuthorIds(env: Env, me: string): Promise<string[]> {
  const { results } = await env.POSTS_DB.prepare(
    `SELECT blocked_id AS id FROM blocks WHERE blocker_id = ?1 AND blocking = 1
     UNION SELECT blocker_id FROM blocks WHERE blocked_id = ?1 AND blocking = 1`,
  )
    .bind(me)
    .all<{ id: string }>();
  return results.map((row) => row.id);
}

/** For a page of posts, in one D1 batch: their galleries in order, and which `me` liked and saved. */
export async function postExtras(env: Env, ids: string[], me: string) {
  const db = env.POSTS_DB;
  const [photoResult, likeResult, saveResult] = await db.batch([
    db
      .prepare(
        `SELECT post_id, photo_id FROM post_photos WHERE post_id IN (${placeholders(ids.length)})
          ORDER BY post_id, position`,
      )
      .bind(...ids),
    db
      .prepare(`SELECT post_id FROM likes WHERE account_id = ? AND post_id IN (${placeholders(ids.length)})`)
      .bind(me, ...ids),
    db
      .prepare(
        `SELECT post_id FROM saved_posts WHERE account_id = ? AND post_id IN (${placeholders(ids.length)})`,
      )
      .bind(me, ...ids),
  ]);
  return {
    photos: (photoResult?.results ?? []) as { post_id: string; photo_id: string }[],
    liked: ((likeResult?.results ?? []) as { post_id: string }[]).map((row) => row.post_id),
    saved: ((saveResult?.results ?? []) as { post_id: string }[]).map((row) => row.post_id),
  };
}

/** A post that isn't deleted or hidden, or null. */
export const postRow = (env: Env, id: string) =>
  env.POSTS_DB.prepare(
    `SELECT ${POST_COLUMNS} FROM posts WHERE id = ? AND deleted_at IS NULL AND hidden_at IS NULL`,
  )
    .bind(id)
    .first<PostRow>();

export interface PostListFilter {
  /** Posts of this group only; null means posts outside any group. */
  groupId: string | null;
  authorId?: string;
  /** Posts of people this person follows, and their own. */
  followedBy?: string;
  questions?: { unanswered?: boolean; topic?: string };
  tag?: string;
  savedBy?: string;
  after?: { createdAt: string; id: string } | null;
}

/** A list of live posts `viewer` isn't blocked from, newest first, at most `limit` rows. */
export async function postListRows(
  env: Env,
  viewer: string,
  filter: PostListFilter,
  limit: number,
): Promise<PostRow[]> {
  const where = ["deleted_at IS NULL", "hidden_at IS NULL", NOT_BLOCKED];
  const params: string[] = [viewer, viewer];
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
    where.push(
      "(author_id = ? OR author_id IN (SELECT followee_id FROM followings WHERE follower_id = ? AND following = 1))",
    );
    params.push(filter.followedBy, filter.followedBy);
  }
  if (filter.after) {
    where.push("(created_at < ? OR (created_at = ? AND id < ?))");
    params.push(filter.after.createdAt, filter.after.createdAt, filter.after.id);
  }
  const { results } = await env.POSTS_DB.prepare(
    `SELECT ${POST_COLUMNS} FROM posts WHERE ${where.join(" AND ")}
      ORDER BY created_at DESC, id DESC LIMIT ?`,
  )
    .bind(...params, limit)
    .all<PostRow>();
  return results;
}

const markProcessed = (db: D1Database, eventId: string, at: string) =>
  db
    .prepare("INSERT INTO processed_events (event_id, processed_at) VALUES (?, ?) ON CONFLICT DO NOTHING")
    .bind(eventId, at);

/** Saves a follow change if it is newer than the stored one, with the event marker, in one batch. */
export async function saveFollowing(
  env: Env,
  change: { eventId: string; followerId: string; followeeId: string; following: boolean; changedAt: string },
  at: string,
): Promise<void> {
  const db = env.POSTS_DB;
  await db.batch([
    markProcessed(db, change.eventId, at),
    db
      .prepare(
        `INSERT INTO followings (follower_id, followee_id, following, changed_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (follower_id, followee_id) DO UPDATE SET following = excluded.following, changed_at = excluded.changed_at
         WHERE excluded.changed_at > followings.changed_at`,
      )
      .bind(change.followerId, change.followeeId, change.following ? 1 : 0, change.changedAt),
  ]);
}

/** Saves a block change if it is newer than the stored one, with the event marker, in one batch. */
export async function saveBlocking(
  env: Env,
  change: { eventId: string; blockerId: string; blockedId: string; blocking: boolean; changedAt: string },
  at: string,
): Promise<void> {
  const db = env.POSTS_DB;
  await db.batch([
    markProcessed(db, change.eventId, at),
    db
      .prepare(
        `INSERT INTO blocks (blocker_id, blocked_id, blocking, changed_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (blocker_id, blocked_id) DO UPDATE SET blocking = excluded.blocking, changed_at = excluded.changed_at
         WHERE excluded.changed_at > blocks.changed_at`,
      )
      .bind(change.blockerId, change.blockedId, change.blocking ? 1 : 0, change.changedAt),
  ]);
}

/** Tag rows of a post (ADR 0038). */
const tagRows = (db: D1Database, postId: string, authorId: string, tags: string[], at: string) =>
  tags.map((tag) =>
    db
      .prepare(
        "INSERT INTO post_tags (post_id, tag, author_id, created_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING",
      )
      .bind(postId, tag, authorId, at),
  );

/** Saves a new post, its gallery, its tags and its event, together or not at all. */
export async function insertPost(
  env: Env,
  post: {
    id: string;
    authorId: string;
    authorName: string;
    body: string | null;
    carId: string | null;
    carTitle: string | null;
    at: string;
    groupId: string | null;
    question: boolean;
    topic: string | null;
    /** Its Explore topics (ADR 0060). */
    topics: { topicIds: string; version: number };
  },
  photoIds: string[],
  tags: string[],
  event: PostCreated,
  /** The retry key (ADR 0078): kept with the post; keys of this author older than `since` go. */
  idempotency?: { key: string; since: string },
): Promise<void> {
  const db = env.POSTS_DB;
  await db.batch([
    ...(idempotency
      ? [
          db
            .prepare("DELETE FROM post_idempotency WHERE author_id = ? AND created_at < ?")
            .bind(post.authorId, idempotency.since),
        ]
      : []),
    db
      .prepare(
        `INSERT INTO posts (id, kind, author_id, author_name, body, car_id, car_title, created_at, updated_at, group_id, question, topic, topic_ids, topics_version)
         VALUES (?, 'post', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        post.id,
        post.authorId,
        post.authorName,
        post.body,
        post.carId,
        post.carTitle,
        post.at,
        post.at,
        post.groupId,
        post.question ? 1 : 0,
        post.topic,
        post.topics.topicIds,
        post.topics.version,
      ),
    ...photoIds.map((photoId, position) =>
      db
        .prepare("INSERT INTO post_photos (post_id, photo_id, position) VALUES (?, ?, ?)")
        .bind(post.id, photoId, position),
    ),
    ...tagRows(db, post.id, post.authorId, tags, post.at),
    outboxInsert(db, event),
    // Last: a second request with the same key fails here, and the whole batch with it.
    ...(idempotency
      ? [
          db
            .prepare("INSERT INTO post_idempotency (author_id, key, post_id, created_at) VALUES (?, ?, ?, ?)")
            .bind(post.authorId, idempotency.key, post.id, post.at),
        ]
      : []),
  ]);
}

/** The post an author's retry key made, if it was made at `since` or later. */
export const postIdForKey = (env: Env, authorId: string, key: string, since: string) =>
  env.POSTS_DB.prepare(
    "SELECT post_id FROM post_idempotency WHERE author_id = ? AND key = ? AND created_at >= ?",
  )
    .bind(authorId, key, since)
    .first<{ post_id: string }>()
    .then((row) => row?.post_id ?? null);

/** How many photos a post has. */
export const photoCountOf = (env: Env, postId: string) =>
  env.POSTS_DB.prepare("SELECT COUNT(*) AS n FROM post_photos WHERE post_id = ?")
    .bind(postId)
    .first<{ n: number }>()
    .then((row) => row?.n ?? 0);

/** Saves a new text and its tags (replacing the old ones), with its event, in one batch. */
export async function savePostEdit(
  env: Env,
  edit: { id: string; body: string | null; topics: { topicIds: string; version: number }; at: string },
  tags: { tags: string[]; authorId: string; at: string },
  event: RevoEvent,
): Promise<void> {
  const db = env.POSTS_DB;
  await db.batch([
    db
      .prepare(
        "UPDATE posts SET body = ?, topic_ids = ?, topics_version = ?, edited_at = ?, updated_at = ? WHERE id = ?",
      )
      .bind(edit.body, edit.topics.topicIds, edit.topics.version, edit.at, edit.at, edit.id),
    db.prepare("DELETE FROM post_tags WHERE post_id = ?").bind(edit.id),
    ...tagRows(db, edit.id, tags.authorId, tags.tags, tags.at),
    outboxInsert(db, event),
  ]);
}

/** Soft-deletes a post with its gallery rows and tags, with its event; returns the gallery's photo ids. */
export async function softDeletePost(env: Env, id: string, at: string, event: RevoEvent): Promise<string[]> {
  const db = env.POSTS_DB;
  const [gallery] = await db.batch<{ photo_id: string }>([
    db.prepare("DELETE FROM post_photos WHERE post_id = ? RETURNING photo_id").bind(id),
    db.prepare("UPDATE posts SET deleted_at = ?, updated_at = ? WHERE id = ?").bind(at, at, id),
    db.prepare("DELETE FROM post_tags WHERE post_id = ?").bind(id),
    outboxInsert(db, event),
  ]);
  return (gallery?.results ?? []).map((row) => row.photo_id);
}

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

/** Whether this person likes this post now. */
export const hasLiked = async (env: Env, postId: string, me: string) =>
  !!(await env.POSTS_DB.prepare("SELECT 1 FROM likes WHERE post_id = ? AND account_id = ?")
    .bind(postId, me)
    .first());

/** Like or unlike, the post's count moved in the same batch (with the event, if any); the new count. */
export async function saveLike(
  env: Env,
  postId: string,
  me: string,
  liked: boolean,
  at: string,
  event: PostLiked | null,
): Promise<number> {
  const db = env.POSTS_DB;
  const change = liked
    ? db
        .prepare(
          "INSERT INTO likes (post_id, account_id, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING",
        )
        .bind(postId, me, at)
    : db.prepare("DELETE FROM likes WHERE post_id = ? AND account_id = ?").bind(postId, me);
  const [, counted] = await db.batch<{ like_count: number }>([
    change,
    bumpCount(db, "posts", "like_count", postId, liked ? 1 : -1),
    ...(event ? [outboxInsert(db, event)] : []),
  ]);
  return counted?.results[0]?.like_count ?? 0;
}

// ---------------------------------------------------------------- comments

/** A live comment of this post, or null. */
export const commentRow = (env: Env, postId: string, commentId: string) =>
  env.POSTS_DB.prepare(
    `SELECT ${COMMENT_COLUMNS} FROM comments WHERE id = ? AND post_id = ? AND deleted_at IS NULL`,
  )
    .bind(commentId, postId)
    .first<CommentRow>();

/** A live comment by id, or null. */
export const liveCommentRow = (env: Env, commentId: string) =>
  env.POSTS_DB.prepare(`SELECT ${COMMENT_COLUMNS} FROM comments WHERE id = ? AND deleted_at IS NULL`)
    .bind(commentId)
    .first<CommentRow>();

/** Top-level live comments of a post, oldest first, after a (createdAt, id) if given. */
export async function topCommentRows(
  env: Env,
  postId: string,
  after: { createdAt: string; id: string } | null,
  limit: number,
): Promise<CommentRow[]> {
  const { results } = await env.POSTS_DB.prepare(
    `SELECT ${COMMENT_COLUMNS} FROM comments
      WHERE post_id = ? AND parent_id IS NULL AND deleted_at IS NULL
        ${after ? "AND (created_at > ? OR (created_at = ? AND id > ?))" : ""}
      ORDER BY created_at, id LIMIT ?`,
  )
    .bind(postId, ...(after ? [after.createdAt, after.createdAt, after.id] : []), limit)
    .all<CommentRow>();
  return results;
}

/** Live replies to these comments, oldest first (at most 500). */
export async function replyRows(env: Env, parentIds: string[]): Promise<CommentRow[]> {
  const { results } = await env.POSTS_DB.prepare(
    `SELECT ${COMMENT_COLUMNS} FROM comments
      WHERE parent_id IN (${placeholders(parentIds.length)}) AND deleted_at IS NULL
      ORDER BY created_at, id LIMIT 500`,
  )
    .bind(...parentIds)
    .all<CommentRow>();
  return results;
}

/** Which of these comments `me` liked. The ids go in as one JSON value: a page and its replies can pass D1's 100. */
export async function likedCommentIds(env: Env, me: string, ids: string[]): Promise<string[]> {
  const { results } = await env.POSTS_DB.prepare(
    "SELECT comment_id FROM comment_likes WHERE account_id = ? AND comment_id IN (SELECT value FROM json_each(?))",
  )
    .bind(me, JSON.stringify(ids))
    .all<{ comment_id: string }>();
  return results.map((row) => row.comment_id);
}

/** Saves a comment and moves the post's count, with the event if any, in one batch. */
export async function insertComment(env: Env, row: CommentRow, event: RevoEvent | null): Promise<void> {
  const db = env.POSTS_DB;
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
    bumpCount(db, "posts", "comment_count", row.post_id, 1),
    ...(event ? [outboxInsert(db, event)] : []),
  ]);
}

export const saveCommentEdit = (env: Env, commentId: string, body: string, at: string) =>
  env.POSTS_DB.prepare("UPDATE comments SET body = ?, edited_at = ? WHERE id = ?")
    .bind(body, at, commentId)
    .run();

/**
 * Soft-deletes a comment and its replies, moves the post's count by the rows deleted, and clears
 * it as the post's pinned comment or best answer, in one batch.
 */
export async function softDeleteComment(env: Env, postId: string, commentId: string, at: string) {
  const db = env.POSTS_DB;
  await db.batch([
    db
      .prepare("UPDATE comments SET deleted_at = ?1 WHERE (id = ?2 OR parent_id = ?2) AND deleted_at IS NULL")
      .bind(at, commentId),
    // Straight after the delete: it removes the comment and its replies from the count.
    bumpCount(db, "posts", "comment_count", postId, -1),
    db
      .prepare("UPDATE posts SET pinned_comment_id = NULL WHERE id = ? AND pinned_comment_id = ?")
      .bind(postId, commentId),
    db.prepare("UPDATE posts SET answer_id = NULL WHERE id = ? AND answer_id = ?").bind(postId, commentId),
  ]);
}

/** Like or unlike a comment, its count moved in the same batch; the new count. */
export async function saveCommentLike(
  env: Env,
  commentId: string,
  me: string,
  liked: boolean,
  at: string,
): Promise<number> {
  const db = env.POSTS_DB;
  const [, counted] = await db.batch<{ like_count: number }>([
    liked
      ? db
          .prepare(
            "INSERT INTO comment_likes (comment_id, account_id, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING",
          )
          .bind(commentId, me, at)
      : db.prepare("DELETE FROM comment_likes WHERE comment_id = ? AND account_id = ?").bind(commentId, me),
    bumpCount(db, "comments", "like_count", commentId, liked ? 1 : -1),
  ]);
  return counted?.results[0]?.like_count ?? 0;
}

export const savePinnedComment = (env: Env, postId: string, commentId: string | null) =>
  env.POSTS_DB.prepare("UPDATE posts SET pinned_comment_id = ? WHERE id = ?").bind(commentId, postId).run();

/** Clears the best answer, and the pin too if the pin was that answer. */
export const clearAnswer = (env: Env, postId: string) =>
  env.POSTS_DB.prepare(
    "UPDATE posts SET answer_id = NULL, pinned_comment_id = CASE WHEN pinned_comment_id = answer_id THEN NULL ELSE pinned_comment_id END WHERE id = ?",
  )
    .bind(postId)
    .run();

/** Sets the best answer and pins it. */
export const saveAnswer = (env: Env, postId: string, commentId: string) =>
  env.POSTS_DB.prepare("UPDATE posts SET answer_id = ?, pinned_comment_id = ? WHERE id = ?")
    .bind(commentId, commentId, postId)
    .run();

// ---------------------------------------------------------------- events

/** Whether this event was handled already. */
export const eventSeen = async (env: Env, eventId: string) =>
  !!(await env.POSTS_DB.prepare("SELECT 1 AS seen FROM processed_events WHERE event_id = ?")
    .bind(eventId)
    .first());

/**
 * Saves the event marker, the automatic car post and its own event in one batch. A second
 * delivery of the same event hits the unique key and the whole batch rolls back.
 */
export async function insertCarAddedPost(
  env: Env,
  sourceEventId: string,
  post: {
    id: string;
    authorId: string;
    authorName: string;
    carId: string;
    carTitle: string;
    createdAt: string;
    topics: { topicIds: string; version: number };
  },
  at: string,
  event: PostCreated,
): Promise<void> {
  const db = env.POSTS_DB;
  await db.batch([
    db.prepare("INSERT INTO processed_events (event_id, processed_at) VALUES (?, ?)").bind(sourceEventId, at),
    db
      .prepare(
        `INSERT INTO posts (id, kind, author_id, author_name, body, car_id, car_title, source_event_id,
                            created_at, updated_at, topic_ids, topics_version)
         VALUES (?, 'car_added', ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        post.id,
        post.authorId,
        post.authorName,
        post.carId,
        post.carTitle,
        sourceEventId,
        post.createdAt,
        at,
        post.topics.topicIds,
        post.topics.version,
      ),
    outboxInsert(db, event),
  ]);
}

// ---------------------------------------------------------------- search, tastes, views

/** Public live posts by id that `me` isn't blocked from (any order). */
export async function publicPostRowsByIds(env: Env, ids: string[], me: string): Promise<PostRow[]> {
  const { results } = await env.POSTS_DB.prepare(
    `SELECT ${POST_COLUMNS} FROM posts WHERE deleted_at IS NULL AND hidden_at IS NULL AND group_id IS NULL AND ${NOT_BLOCKED} AND id IN (${placeholders(ids.length)})`,
  )
    .bind(me, me, ...ids)
    .all<PostRow>();
  return results;
}

export type SearchRow = Pick<PostRow, "id" | "body" | "car_title" | "like_count" | "created_at">;

/** What search needs of one public live post, or null. */
export const searchRow = (env: Env, id: string) =>
  env.POSTS_DB.prepare(
    "SELECT id, body, car_title, like_count, created_at FROM posts WHERE id = ? AND deleted_at IS NULL AND hidden_at IS NULL AND group_id IS NULL",
  )
    .bind(id)
    .first<SearchRow>();

/**
 * Public live posts after a `createdAt|id` cursor, oldest first. The cursor is compared as a row
 * value `(created_at, id) > (?, ?)`, so SQLite starts at it in idx_posts_feed instead of reading
 * every older post on each page.
 */
export async function searchRowsAfter(env: Env, after: string | null, limit: number): Promise<SearchRow[]> {
  const split = after === null ? -1 : after.indexOf("|");
  const cursor =
    after === null
      ? null
      : [after.slice(0, split < 0 ? after.length : split), split < 0 ? "" : after.slice(split + 1)];
  const { results } = await env.POSTS_DB.prepare(
    `SELECT id, body, car_title, like_count, created_at FROM posts
      WHERE deleted_at IS NULL AND hidden_at IS NULL AND group_id IS NULL${cursor ? " AND (created_at, id) > (?, ?)" : ""}
      ORDER BY created_at, id LIMIT ?`,
  )
    .bind(...(cursor ?? []), limit)
    .all<SearchRow>();
  return results;
}

/** Author and car of these not-deleted posts. */
export async function postFactRows(env: Env, ids: string[]) {
  const { results } = await env.POSTS_DB.prepare(
    `SELECT id, author_id, car_id FROM posts WHERE deleted_at IS NULL AND id IN (${placeholders(ids.length)})`,
  )
    .bind(...ids)
    .all<{ id: string; author_id: string; car_id: string | null }>();
  return results;
}

/** Adds viewing time per post (capped at an hour) and the last time seen, in one batch. */
export async function saveViews(env: Env, me: string, views: { postId: string; ms: number }[], at: string) {
  const db = env.POSTS_DB;
  await db.batch(
    views.map((view) =>
      db
        .prepare(
          `INSERT INTO post_views (account_id, post_id, ms, seen_at) VALUES (?, ?, ?, ?)
           ON CONFLICT (account_id, post_id) DO UPDATE SET ms = MIN(post_views.ms + excluded.ms, 3600000),
             seen_at = excluded.seen_at`,
        )
        .bind(me, view.postId, view.ms, at),
    ),
  );
}

export const deleteViews = (env: Env, me: string) =>
  env.POSTS_DB.prepare("DELETE FROM post_views WHERE account_id = ?").bind(me).run();

/** Which of these posts `me` has seen. The ids go in as one JSON value (D1 binds at most 100). */
export async function seenPostIds(env: Env, me: string, ids: string[]): Promise<string[]> {
  const { results } = await env.POSTS_DB.prepare(
    "SELECT post_id FROM post_views WHERE account_id = ? AND post_id IN (SELECT value FROM json_each(?))",
  )
    .bind(me, JSON.stringify(ids))
    .all<{ post_id: string }>();
  return results.map((row) => row.post_id);
}

// ---------------------------------------------------------------- tags, saved

/** Tags used since `week`: posts, people, and people since `day`; ranked; at least `minPeople`. */
export async function trendingTagRows(
  env: Env,
  args: { day: string; week: string; minPeople: number; limit: number },
) {
  const { results } = await env.POSTS_DB.prepare(
    `SELECT tag, COUNT(*) AS posts, COUNT(DISTINCT author_id) AS people,
            COUNT(DISTINCT CASE WHEN created_at >= ? THEN author_id END) AS today
       FROM post_tags WHERE created_at >= ?
      GROUP BY tag HAVING people >= ?
      ORDER BY (people + 3 * today) DESC, posts DESC, tag
      LIMIT ?`,
  )
    .bind(args.day, args.week, args.minPeople, args.limit)
    .all<{ tag: string; posts: number; people: number }>();
  return results;
}

export const saveSaved = (env: Env, me: string, postId: string, saved: boolean, at: string) =>
  (saved
    ? env.POSTS_DB.prepare(
        "INSERT INTO saved_posts (account_id, post_id, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING",
      ).bind(me, postId, at)
    : env.POSTS_DB.prepare("DELETE FROM saved_posts WHERE account_id = ? AND post_id = ?").bind(me, postId)
  ).run();

// ---------------------------------------------------------------- For you (ADR 0023)

export type ForYouRow = Pick<PostRow, "id" | "created_at" | "like_count" | "comment_count" | "car_title">;
const FOR_YOU_ROW = "id, created_at, like_count, comment_count, car_title";

/** Ids of public posts since `since` (newest 1,000), by likes × 2 + comments × 3, at most 60. */
export async function popularPostIds(env: Env, since: string): Promise<string[]> {
  const { results } = await env.POSTS_DB.prepare(
    `SELECT id FROM (
     SELECT id, like_count, comment_count, created_at FROM posts
      WHERE deleted_at IS NULL AND hidden_at IS NULL AND group_id IS NULL AND created_at > ?
      ORDER BY created_at DESC LIMIT 1000)
    ORDER BY like_count * 2 + comment_count * 3 DESC, created_at DESC LIMIT 60`,
  )
    .bind(since)
    .all<{ id: string }>();
  return results.map((row) => row.id);
}

/**
 * For you candidates in one batch, never `me`'s own posts, blocked people's or those of accounts
 * waiting for deletion (hidden_at, ADR 0043). Id lists go in as one JSON value each, because D1
 * binds at most 100 values per query. Public posts with
 * these ids; public posts about these makes among the newest 500 (20); the newest public posts
 * (30); the newest posts of these groups (20).
 */
export async function forYouCandidateRows(
  env: Env,
  me: string,
  args: { picked: string[]; makes: string[]; groups: string[] },
) {
  const db = env.POSTS_DB;
  const { picked, makes, groups } = args;
  const live = `deleted_at IS NULL AND hidden_at IS NULL AND author_id != ? AND ${NOT_BLOCKED}`;
  const visible = `${live} AND group_id IS NULL`;
  const [byId, garage, newest, group] = await db.batch<ForYouRow>([
    db
      .prepare(`SELECT ${FOR_YOU_ROW} FROM posts WHERE ${visible} AND id IN (SELECT value FROM json_each(?))`)
      .bind(me, me, me, JSON.stringify(picked)),
    db
      .prepare(
        `SELECT ${FOR_YOU_ROW} FROM (SELECT * FROM posts ORDER BY created_at DESC LIMIT 500)
          WHERE ${visible} AND ${makes.length ? `(${makes.map(() => "LOWER(car_title) LIKE ?").join(" OR ")})` : "0"}
          LIMIT 20`,
      )
      .bind(me, me, me, ...makes.map((make) => `%${make}%`)),
    db
      .prepare(`SELECT ${FOR_YOU_ROW} FROM posts WHERE ${visible} ORDER BY created_at DESC LIMIT 30`)
      .bind(me, me, me),
    db
      .prepare(
        `SELECT ${FOR_YOU_ROW} FROM posts WHERE ${live}
          AND group_id IN (SELECT value FROM json_each(?)) ORDER BY created_at DESC LIMIT 20`,
      )
      .bind(me, me, me, JSON.stringify(groups)),
  ]);
  return {
    byId: byId?.results ?? [],
    garage: garage?.results ?? [],
    newest: newest?.results ?? [],
    groups: group?.results ?? [],
  };
}

/**
 * Live posts by id that `me` isn't blocked from and whose author isn't waiting for deletion:
 * public ones, or in one of these groups. Both lists go in as JSON (D1 binds at most 100).
 */
export async function forYouPageRows(
  env: Env,
  me: string,
  ids: string[],
  groupIds: string[],
): Promise<PostRow[]> {
  const { results } = await env.POSTS_DB.prepare(
    `SELECT ${POST_COLUMNS} FROM posts WHERE deleted_at IS NULL AND hidden_at IS NULL AND ${NOT_BLOCKED}
      AND id IN (SELECT value FROM json_each(?))
      AND (group_id IS NULL OR group_id IN (SELECT value FROM json_each(?)))`,
  )
    .bind(me, me, JSON.stringify(ids), JSON.stringify(groupIds))
    .all<PostRow>();
  return results;
}

// ---------------------------------------------------------------- for other modules (posts/public.ts)

/** How many posts someone has (outside groups). One indexed count (idx_posts_author). */
export const postsCountRow = (env: Env, accountId: string) =>
  env.POSTS_DB.prepare(
    "SELECT COUNT(*) AS n FROM posts WHERE author_id = ? AND deleted_at IS NULL AND group_id IS NULL",
  )
    .bind(accountId)
    .first<{ n: number }>()
    .then((row) => row?.n ?? 0);

// ---------------------------------------------------------------- shared posts (ADR 0051)

/** Saves a group post that shares a post or listing, with its event, together or not at all. */
export async function saveSharedPost(
  env: Env,
  row: {
    id: string;
    authorId: string;
    authorName: string;
    body: string | null;
    groupId: string;
    sharedKind: "post" | "listing";
    sharedId: string;
    at: string;
    topics: { topicIds: string; version: number };
  },
  event: PostCreated,
): Promise<void> {
  const db = env.POSTS_DB;
  await db.batch([
    db
      .prepare(
        `INSERT INTO posts (id, kind, author_id, author_name, body, created_at, updated_at, group_id, question, shared_kind, shared_id, topic_ids, topics_version)
         VALUES (?, 'post', ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`,
      )
      .bind(
        row.id,
        row.authorId,
        row.authorName,
        row.body,
        row.at,
        row.at,
        row.groupId,
        row.sharedKind,
        row.sharedId,
        row.topics.topicIds,
        row.topics.version,
      ),
    outboxInsert(db, event),
  ]);
}

/** Whether this person already has a live share of this thing in this group. */
export async function hasSharedInto(env: Env, me: string, sharedId: string, groupId: string) {
  const row = await env.POSTS_DB.prepare(
    `SELECT 1 AS ok FROM posts WHERE author_id = ? AND shared_id = ? AND group_id = ? AND deleted_at IS NULL LIMIT 1`,
  )
    .bind(me, sharedId, groupId)
    .first();
  return !!row;
}

/** How many shared posts this person made since a time. */
export async function sharesSince(env: Env, me: string, since: string): Promise<number> {
  const row = await env.POSTS_DB.prepare(
    `SELECT COUNT(*) AS n FROM posts WHERE author_id = ? AND shared_id IS NOT NULL AND created_at > ?`,
  )
    .bind(me, since)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

/**
 * Of these post ids, the ones that still exist, aren't hidden, and whose author and `me` haven't
 * blocked each other; with their group.
 */
export async function livePostsFor(
  env: Env,
  me: string,
  ids: string[],
): Promise<{ id: string; group_id: string | null }[]> {
  if (ids.length === 0) return [];
  const { results } = await env.POSTS_DB.prepare(
    `SELECT id, group_id FROM posts
      WHERE id IN (SELECT value FROM json_each(?1)) AND deleted_at IS NULL AND hidden_at IS NULL
        AND author_id NOT IN (
          SELECT blocked_id FROM blocks WHERE blocker_id = ?2 AND blocking = 1
          UNION SELECT blocker_id FROM blocks WHERE blocked_id = ?2 AND blocking = 1)`,
  )
    .bind(JSON.stringify(ids), me)
    .all<{ id: string; group_id: string | null }>();
  return results;
}

// ---------------------------------------------------------------- account removal and reports (ADR 0056)

/** Posts `me` liked (to undo each like through the service, so counts stay right). */
export const likedPostIdsOf = (env: Env, me: string) =>
  env.POSTS_DB.prepare("SELECT post_id FROM likes WHERE account_id = ?")
    .bind(me)
    .all<{ post_id: string }>()
    .then((r) => r.results.map((row) => row.post_id));

/** Comments `me` liked, with their post. */
export const likedCommentsOf = (env: Env, me: string) =>
  env.POSTS_DB.prepare(
    "SELECT c.post_id, cl.comment_id FROM comment_likes cl JOIN comments c ON c.id = cl.comment_id WHERE cl.account_id = ?",
  )
    .bind(me)
    .all<{ post_id: string; comment_id: string }>()
    .then((r) => r.results);

/** Comments by `author` that are not deleted yet; only top-level ones when `topLevelOnly`. */
export const liveCommentsOf = (env: Env, author: string, topLevelOnly: boolean) =>
  env.POSTS_DB.prepare(
    `SELECT post_id, id FROM comments WHERE author_id = ? AND deleted_at IS NULL${topLevelOnly ? " AND parent_id IS NULL" : ""}`,
  )
    .bind(author)
    .all<{ post_id: string; id: string }>()
    .then((r) => r.results);

/** Photo ids of every post by `author`. */
export const postPhotoIdsOfAuthor = (env: Env, author: string) =>
  env.POSTS_DB.prepare(
    "SELECT pp.photo_id FROM post_photos pp JOIN posts p ON p.id = pp.post_id WHERE p.author_id = ?",
  )
    .bind(author)
    .all<{ photo_id: string }>()
    .then((r) => r.results.map((row) => row.photo_id));

/** Ids of every post by `author`, deleted ones too. */
export const postIdsOfAuthor = (env: Env, author: string) =>
  env.POSTS_DB.prepare("SELECT id FROM posts WHERE author_id = ?")
    .bind(author)
    .all<{ id: string }>()
    .then((r) => r.results.map((row) => row.id));

/**
 * Erases an account's rows in one batch: photos and tags of their posts, the words of their posts
 * and comments (kept as empty tombstones), and their likes, views, saves, follows and blocks.
 */
export async function eraseAuthorRows(env: Env, me: string, now: string): Promise<void> {
  const db = env.POSTS_DB;
  await db.batch([
    db
      .prepare("DELETE FROM post_photos WHERE post_id IN (SELECT id FROM posts WHERE author_id = ?)")
      .bind(me),
    db.prepare("DELETE FROM post_tags WHERE author_id = ?").bind(me),
    db
      .prepare(
        "UPDATE posts SET body = NULL, car_title = NULL, topic = NULL, topic_ids = NULL, author_name = '', deleted_at = COALESCE(deleted_at, ?) WHERE author_id = ?",
      )
      .bind(now, me),
    db
      .prepare(
        "UPDATE comments SET body = '', gif = NULL, author_name = '', deleted_at = COALESCE(deleted_at, ?) WHERE author_id = ?",
      )
      .bind(now, me),
    db.prepare("DELETE FROM likes WHERE account_id = ?").bind(me),
    db.prepare("DELETE FROM comment_likes WHERE account_id = ?").bind(me),
    db.prepare("DELETE FROM post_views WHERE account_id = ?").bind(me),
    db.prepare("DELETE FROM saved_posts WHERE account_id = ?").bind(me),
    db.prepare("DELETE FROM post_idempotency WHERE author_id = ?").bind(me),
    db.prepare("DELETE FROM followings WHERE follower_id = ?1 OR followee_id = ?1").bind(me),
    db.prepare("DELETE FROM blocks WHERE blocker_id = ?1 OR blocked_id = ?1").bind(me),
  ]);
}

/** Hides (a time) or shows (null) every post by `author`; returns their ids. */
export const setAuthorPostsHiddenRows = (env: Env, author: string, at: string | null) =>
  env.POSTS_DB.prepare("UPDATE posts SET hidden_at = ? WHERE author_id = ? RETURNING id")
    .bind(at, author)
    .all<{ id: string }>()
    .then((r) => r.results.map((row) => row.id));

/** A live post: its author, words (null for a photo-only post) and group. */
export const livePostForReport = (env: Env, id: string) =>
  env.POSTS_DB.prepare(
    "SELECT author_id, body, group_id, created_at FROM posts WHERE id = ? AND deleted_at IS NULL",
  )
    .bind(id)
    .first<{ author_id: string; body: string | null; group_id: string | null; created_at: string }>();

/** A live comment on a live post: its author, words (never null: comments.body is NOT NULL) and the post's group. */
export const liveCommentForReport = (env: Env, id: string, postId: string) =>
  env.POSTS_DB.prepare(
    `SELECT c.author_id, c.body, p.group_id, c.created_at FROM comments c JOIN posts p ON p.id = c.post_id
      WHERE c.id = ? AND c.post_id = ? AND c.deleted_at IS NULL AND p.deleted_at IS NULL`,
  )
    .bind(id, postId)
    .first<{ author_id: string; body: string; group_id: string | null; created_at: string }>();

// ---------------------------------------------------------------- admin dashboard and data export (ADR 0057)

/** Posts, likes or comments made per day since that day (the admin dashboard). */
export const createdPerDayRows = (env: Env, table: "posts" | "likes" | "comments", since: string) =>
  env.POSTS_DB.prepare(
    `SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS n FROM ${table} WHERE created_at >= ? GROUP BY day ORDER BY day`,
  )
    .bind(since)
    .all<{ day: string; n: number }>()
    .then((r) => r.results);

/** Someone's own posts, comments and likes, as stored ("download my data"). */
export async function personalPostRows(env: Env, me: string) {
  const [posts, comments, likes] = await env.POSTS_DB.batch<Record<string, unknown>>([
    env.POSTS_DB.prepare("SELECT * FROM posts WHERE author_id = ? AND deleted_at IS NULL").bind(me),
    env.POSTS_DB.prepare("SELECT * FROM comments WHERE author_id = ?").bind(me),
    env.POSTS_DB.prepare("SELECT post_id, created_at FROM likes WHERE account_id = ?").bind(me),
  ]);
  return { posts: posts!.results, comments: comments!.results, likes: likes!.results };
}
