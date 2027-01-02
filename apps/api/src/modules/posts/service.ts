import { storedGif } from "../../lib/gifs";
import { assertCanPost, canReadGroup, groupsIModerate, isGroupModerator } from "../groups/service";
import { avatarUrls } from "../people/service";
import { extractTags, IDEMPOTENCY_HOURS, MAX_POST_PHOTOS, type TrendingTag } from "@revo/contracts";
import type { CommentPage, LikeState, Post, PostComment, PostInput, PostPage } from "@revo/contracts";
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
import type { PhotoStore, PhotoType } from "../../lib/photos";
import { nowIso } from "../../lib/time";
import { carsByIds } from "../garage/public";
import { topicsOf } from "./explore";
import {
  clearAnswer,
  commentRow,
  deleteViews,
  eventSeen,
  hasLiked,
  hiddenAuthorIds,
  insertCarAddedPost,
  insertComment,
  insertPost,
  postIdForKey,
  likedCommentIds,
  liveCommentRow,
  photoCountOf,
  postExtras,
  postFactRows,
  postListRows,
  postRow,
  publicPostRowsByIds,
  replyRows,
  saveAnswer,
  saveBlocking,
  saveCommentEdit,
  saveCommentLike,
  saveFollowing,
  saveLike,
  savePinnedComment,
  savePostEdit,
  saveSaved,
  saveViews,
  searchRow,
  searchRowsAfter,
  softDeleteComment,
  softDeletePost,
  topCommentRows,
  trendingTagRows,
  type CommentRow,
  type PostRow,
  type SearchRow,
} from "./repository";
import { sharedRefs } from "./shared";

export { NOT_BLOCKED, placeholders, POST_COLUMNS, type PostRow } from "./repository";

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
/** Everyone the viewer must not see, either way round. */
async function hiddenAuthors(env: Env, me: string): Promise<Set<string>> {
  return new Set(await hiddenAuthorIds(env, me));
}

/**
 * Turns a page of rows into posts with a fixed number of queries, whatever the page size:
 * galleries and "did I like these?" in one D1 batch, and the cars' current photos in one call
 * to the garage module.
 */
export async function toPosts(env: Env, rows: PostRow[], me: string): Promise<Post[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((row) => row.id);
  const carIds = rows.flatMap((row) => (row.car_id ? [row.car_id] : []));
  const [extras, cars, shared, moderated] = await Promise.all([
    postExtras(env, ids, me),
    carsByIds(env, carIds),
    sharedRefs(env, me, rows),
    // Group moderators may delete posts in their groups (ADR 0030), so the apps are told (ADR 0054).
    groupsIModerate(
      env,
      me,
      rows.flatMap((row) => (row.group_id ? [row.group_id] : [])),
    ),
  ]);

  const galleries = new Map<string, string[]>();
  for (const row of extras.photos) {
    galleries.set(row.post_id, [...(galleries.get(row.post_id) ?? []), photoUrl(row.photo_id)]);
  }
  const liked = new Set(extras.liked);
  const saved = new Set(extras.saved);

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
  const row = await postRow(env, id);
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
  // Group posts only show inside their group (and For you for members), never in other lists.
  const results = await postListRows(
    env,
    me,
    {
      groupId: filter.groupId ?? null,
      authorId: filter.authorId,
      followedBy: filter.followedBy,
      questions: filter.questions,
      tag: filter.tag,
      savedBy: filter.savedBy,
      after: decodeCursor(filter.cursor),
    },
    size + 1,
  );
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
  await saveFollowing(env, { eventId: event.id, ...event.data, changedAt: event.occurredAt }, nowIso());
}

/** Keeps the posts module's copy of blocks up to date; out-of-order events are safe. */
export async function applyPersonBlocked(env: Env, event: PersonBlocked): Promise<void> {
  await saveBlocking(env, { eventId: event.id, ...event.data, changedAt: event.occurredAt }, nowIso());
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

/** The start of the window in which a retry key still counts (ADR 0078). */
const keySince = () => new Date(Date.now() - IDEMPOTENCY_HOURS * 3600_000).toISOString();

/**
 * A retry of a post already made (same author, same Idempotency-Key within a day): that post,
 * so a lost answer never makes a second one. Null when the key is new or absent.
 */
export async function repeatedPost(env: Env, caller: Caller, key: string | undefined): Promise<Post | null> {
  if (!key) return null;
  const postId = await postIdForKey(env, caller.accountId, key, keySince());
  return postId ? getPost(env, postId, caller.accountId) : null;
}

export async function createPost(
  env: Env,
  photos: PhotoStore,
  caller: Caller,
  input: PostInput,
  files: { bytes: ArrayBuffer; type: PhotoType }[],
  idempotencyKey?: string,
): Promise<{ post: Post; eventId: string | null }> {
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
    // The post, its gallery and its event are saved together or not at all. Group posts get no
    // tags, so their tags stay in the group.
    await insertPost(
      env,
      {
        id: postId,
        authorId: caller.accountId,
        authorName: caller.displayName,
        body: input.body ?? null,
        carId: car?.id ?? null,
        carTitle: car?.title ?? null,
        at: now,
        groupId: input.groupId ?? null,
        question: !!input.question,
        topic: input.question ? input.topic?.trim() || car?.title.split(" ")[1] || null : null,
        topics: topicsOf(input.body ?? null, car?.title ?? null),
      },
      photoIds,
      input.groupId ? [] : extractTags(input.body),
      event,
      idempotencyKey ? { key: idempotencyKey, since: keySince() } : undefined,
    );
  } catch (error) {
    await Promise.all(photoIds.map((photoId) => photos.delete(photoId)));
    // Two requests with one key at the same time: the other one made the post; answer with it.
    const earlier = await repeatedPost(env, caller, idempotencyKey);
    if (earlier) return { post: earlier, eventId: null };
    throw error;
  }
  return { post: await getPost(env, postId, caller.accountId), eventId: event.id };
}

export async function updatePost(env: Env, me: string, id: string, body: string): Promise<Post> {
  const row = await findOwnPostRow(env, id, me);
  if (!body && row.kind === "post" && (await photoCountOf(env, id)) === 0)
    throw ApiError.validation({ body: "post.empty" });
  const now = nowIso();
  await savePostEdit(
    env,
    { id, body: body || null, topics: topicsOf(body || null, row.car_title), at: now },
    // Keeps the post's first time, so editing doesn't push old posts up the trending list.
    { tags: row.group_id ? [] : extractTags(body), authorId: row.author_id, at: row.created_at },
    searchChanged("post", id),
  );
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
  // The author, or a moderator of the group it's in (ADR 0030).
  const row = await findPostRow(env, id);
  const groupMod = row.group_id ? await isGroupModerator(env, me, row.group_id) : false;
  // Admins remove reported posts (ADR 0031).
  if (row.author_id !== me && !groupMod && !asAdmin) throw ApiError.notFound("No such post");
  const now = nowIso();
  const gallery = await softDeletePost(env, id, now, searchChanged("post", id));
  await Promise.all(gallery.map((photoId) => photos.delete(photoId)));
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
  const me = caller.accountId;
  const post = await findVisiblePostRow(env, postId, me);
  // Tell the author about a new like (not a repeat tap, not their own post).
  const already = await hasLiked(env, postId, me);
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
  const likeCount = await saveLike(env, postId, me, liked, nowIso(), event);
  return { state: { likeCount, likedByMe: liked }, eventId: event?.id };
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

async function findComment(env: Env, postId: string, commentId: string): Promise<CommentRow> {
  const row = await commentRow(env, postId, commentId);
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
  const post = await findVisiblePostRow(env, postId, me);
  const after = decodeCursor(cursor);
  const results = await topCommentRows(env, postId, after, COMMENT_PAGE_SIZE + 1);
  let rows = results.slice(0, COMMENT_PAGE_SIZE);
  const last = rows.at(-1);
  // The pinned comment always shows first, on the first page only.
  if (!after && post.pinned_comment_id) {
    const pinned =
      rows.find((row) => row.id === post.pinned_comment_id) ??
      (await liveCommentRow(env, post.pinned_comment_id));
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
    replies = (await replyRows(env, ids)).filter((reply) => !hidden.has(reply.author_id));
    const all = [...ids, ...replies.map((reply) => reply.id)];
    liked = new Set(await likedCommentIds(env, me, all));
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
  // Blocked either way, or a private group I'm not in: the post looks gone (ADR 0030).
  const post = await findVisiblePostRow(env, postId, caller.accountId);
  // Blocked people's comments can't be answered.
  const hidden = await hiddenAuthors(env, caller.accountId);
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
  const mentions = await mentionable(env, post, hidden, input.mentions ?? [], caller.accountId);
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
  await insertComment(env, row, tellsSomeone ? event : null);
  return {
    comment: (await withAvatars(env, [toComment(row, caller.accountId, post, new Set())]))[0]!,
    eventId: tellsSomeone ? event.id : undefined,
  };
}

/**
 * Who a comment may alert by @mention: not the writer, no one blocked either way, and in a group
 * only people who can read the group. Anyone else is dropped quietly, so a mention never leaks a
 * private group's words or gets round a block (ADR 0030). The contract allows at most 10.
 */
async function mentionable(
  env: Env,
  post: PostRow,
  hidden: Set<string>,
  ids: string[],
  me: string,
): Promise<string[]> {
  const wanted = [...new Set(ids)].filter((id) => id !== me && !hidden.has(id));
  if (!post.group_id) return wanted;
  const groupId = post.group_id;
  const allowed = await Promise.all(wanted.map((id) => canReadGroup(env, id, groupId)));
  return wanted.filter((_, i) => allowed[i]);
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
  await saveCommentEdit(env, commentId, body, editedAt);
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
  const post = await findPostRow(env, postId);
  const comment = await findComment(env, postId, commentId);
  const groupMod = post.group_id ? await isGroupModerator(env, me, post.group_id) : false;
  if (comment.author_id !== me && post.author_id !== me && !groupMod && !asAdmin)
    throw ApiError.notFound("No such comment");
  await softDeleteComment(env, postId, commentId, nowIso());
}

/** Like or unlike a comment; the count is recounted in the same batch. */
export async function setCommentLike(
  env: Env,
  me: string,
  postId: string,
  commentId: string,
  liked: boolean,
): Promise<{ likeCount: number; likedByMe: boolean }> {
  await findVisiblePostRow(env, postId, me);
  await findComment(env, postId, commentId);
  const likeCount = await saveCommentLike(env, commentId, me, liked, nowIso());
  return { likeCount, likedByMe: liked };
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
  await savePinnedComment(env, postId, commentId);
}

// ---------------------------------------------------------------- events

/**
 * car.added → an automatic "added a car to their garage" post, exactly once.
 * The event id goes into processed_events in the same transaction as the post and its own
 * post.created event; a second delivery hits the unique key and the whole batch rolls back.
 * Returns the id of the post.created event to relay, or null when nothing was done.
 */
export async function applyCarAdded(env: Env, event: CarAdded): Promise<string | null> {
  if (await eventSeen(env, event.id)) return null;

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
    await insertCarAddedPost(
      env,
      event.id,
      {
        id: postId,
        authorId: ownerId,
        authorName: ownerName ?? "",
        carId,
        carTitle: `${year} ${make} ${model}`,
        createdAt: event.occurredAt,
        topics: topicsOf(null, `${year} ${make} ${model}`),
      },
      now,
      created,
    );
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
  const results = await publicPostRowsByIds(env, ids, me);
  const byId = new Map(results.map((row) => [row.id, row]));
  return toPosts(
    env,
    ids.flatMap((id) => byId.get(id) ?? []),
    me,
  );
}

const toSearchDoc = (row: SearchRow): SearchDoc => ({
  kind: "post",
  id: row.id,
  text: [row.body, row.car_title].filter(Boolean).join("\n"),
  boost: row.like_count,
  createdAt: row.created_at,
});

/** What search keeps for one post, or null when it is gone. */
export async function postSearchDoc(env: Env, id: string): Promise<SearchDoc | null> {
  const row = await searchRow(env, id);
  return row ? toSearchDoc(row) : null;
}

/** A page of posts for the first fill of the search index, oldest first. */
export async function postSearchDocs(env: Env, after: string | null, limit: number) {
  const results = await searchRowsAfter(env, after, limit);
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
  const results = await postFactRows(env, unique);
  return new Map(results.map((row) => [row.id, { authorId: row.author_id, carId: row.car_id }]));
}

/** Remembers which posts someone saw and for how long; seen posts rank lower in For you. */
export async function recordViews(env: Env, me: string, views: { postId: string; ms: number }[]) {
  if (views.length === 0) return;
  await saveViews(env, me, views, new Date().toISOString());
}

/** Forgets which posts someone saw (Reset on Your interests). */
export async function forgetViews(env: Env, me: string): Promise<void> {
  await deleteViews(env, me);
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
  if (!commentId) {
    await clearAnswer(env, postId);
    return null;
  }
  const comment = await findComment(env, postId, commentId);
  if (comment.parent_id) throw ApiError.validation({ commentId: "comment.parent" });
  if (comment.author_id === me) throw ApiError.validation({ commentId: "answer.own" });
  await saveAnswer(env, postId, commentId);
  return comment.author_id;
}

// ---------------------------------------------------------------- hashtags (ADR 0038)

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
  const results = await trendingTagRows(env, {
    day,
    week,
    minPeople: TREND_MIN_PEOPLE,
    limit: Math.min(Math.max(limit, 1), 30),
  });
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
  await saveSaved(env, me, postId, saved, nowIso());
  return { savedByMe: saved };
}

/** My saved posts that I can still see, newest first. */
export function savedPosts(env: Env, me: string, cursor?: string, limit?: number): Promise<PostPage> {
  return page(env, me, { savedBy: me, cursor, limit });
}
