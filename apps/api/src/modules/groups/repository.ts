/**
 * SQL for the groups module. No rules here: the service decides who may do what. New code puts its
 * queries here; older queries still live in service.ts until they move (ADR 0052).
 */
import type { Env } from "../../env";

export interface PostableGroupRow {
  id: string;
  name: string;
  photo_id: string | null;
  visibility: "public" | "private";
}

/**
 * Groups where `me` is an active member and not muted at `now` (posting rules, ADR 0030);
 * optionally only names containing `q`.
 */
export async function groupsOpenToPostFor(
  env: Env,
  me: string,
  now: string,
  q: string | null,
  limit: number,
): Promise<PostableGroupRow[]> {
  const { results } = await env.GROUPS_DB.prepare(
    `SELECT g.id, g.name, g.photo_id, g.visibility FROM group_members m
       JOIN groups g ON g.id = m.group_id
      WHERE m.account_id = ?1 AND m.status = 'active' AND (m.muted_until IS NULL OR m.muted_until <= ?2)
        AND g.deleted_at IS NULL ${q ? "AND g.name LIKE ?4 ESCAPE '\\'" : ""}
      ORDER BY g.name COLLATE NOCASE LIMIT ?3`,
  )
    .bind(me, now, limit, ...(q ? [`%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`] : []))
    .all<PostableGroupRow>();
  return results;
}

/** A group's visibility, or null if it doesn't exist (or was deleted). */
export async function groupVisibilityRow(env: Env, id: string): Promise<"public" | "private" | null> {
  const row = await env.GROUPS_DB.prepare("SELECT visibility FROM groups WHERE id = ? AND deleted_at IS NULL")
    .bind(id)
    .first<{ visibility: "public" | "private" }>();
  return row?.visibility ?? null;
}

/** Of these groups, the ones where `me` is an active owner or moderator. */
export async function moderatedGroupIdsOf(env: Env, me: string, groupIds: string[]): Promise<string[]> {
  const { results } = await env.GROUPS_DB.prepare(
    `SELECT group_id FROM group_members
      WHERE account_id = ? AND status = 'active' AND role IN ('owner', 'moderator')
        AND group_id IN (SELECT value FROM json_each(?))`,
  )
    .bind(me, JSON.stringify(groupIds))
    .all<{ group_id: string }>();
  return results.map((row) => row.group_id);
}
