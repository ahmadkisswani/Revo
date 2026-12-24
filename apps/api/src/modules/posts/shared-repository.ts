/**
 * SQL for shared posts (ADR 0051): a group post that carries a post or Market listing as a card.
 * No rules here; posts/shared.ts decides.
 */
import type { Env } from "../../env";

/** The statement that saves a shared group post (run in a batch with its event). */
export function insertSharedPost(
  db: D1Database,
  row: {
    id: string;
    authorId: string;
    authorName: string;
    body: string | null;
    groupId: string;
    sharedKind: "post" | "listing";
    sharedId: string;
    at: string;
  },
) {
  return db
    .prepare(
      `INSERT INTO posts (id, kind, author_id, author_name, body, created_at, updated_at, group_id, question, shared_kind, shared_id)
       VALUES (?, 'post', ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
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
    );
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
