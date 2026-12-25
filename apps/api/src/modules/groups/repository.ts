/**
 * SQL for the groups module (ADR 0053). No rules here: the service decides who may do what.
 */
import type { GroupRole, GroupStatus } from "@revo/contracts";
import type { Env } from "../../env";

export interface GroupRow {
  id: string;
  name: string;
  about: string;
  rules: string;
  make: string | null;
  model: string | null;
  visibility: "public" | "private";
  photo_id: string | null;
  owner_id: string;
  member_count: number;
  created_at: string;
}
export interface MemberRow {
  account_id: string;
  role: GroupRole;
  status: GroupStatus;
  muted_until: string | null;
}

const GROUP_COLUMNS =
  "id, name, about, rules, make, model, visibility, photo_id, owner_id, member_count, created_at";

/** A group that isn't deleted, or null. */
export const groupRow = (env: Env, id: string) =>
  env.GROUPS_DB.prepare(`SELECT ${GROUP_COLUMNS} FROM groups WHERE id = ? AND deleted_at IS NULL`)
    .bind(id)
    .first<GroupRow>();

/** Someone's membership row in a group (any status), or null. */
export const memberRow = (env: Env, groupId: string, accountId: string) =>
  env.GROUPS_DB.prepare(
    "SELECT account_id, role, status, muted_until FROM group_members WHERE group_id = ? AND account_id = ?",
  )
    .bind(groupId, accountId)
    .first<MemberRow>();

/** Ids of groups someone is an active member of (at most 200). */
export const activeGroupIdsOf = (env: Env, me: string) =>
  env.GROUPS_DB.prepare(
    "SELECT group_id FROM group_members WHERE account_id = ? AND status = 'active' LIMIT 200",
  )
    .bind(me)
    .all<{ group_id: string }>()
    .then((r) => r.results.map((row) => row.group_id));

/** Saves a new group with its owner as the first active member, in one batch. */
export async function insertGroup(
  env: Env,
  group: {
    id: string;
    name: string;
    about: string;
    rules: string;
    make: string | null;
    model: string | null;
    visibility: "public" | "private";
    ownerId: string;
    at: string;
  },
): Promise<void> {
  const db = env.GROUPS_DB;
  await db.batch([
    db
      .prepare(
        `INSERT INTO groups (id, name, about, rules, make, model, visibility, owner_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        group.id,
        group.name,
        group.about,
        group.rules,
        group.make,
        group.model,
        group.visibility,
        group.ownerId,
        group.at,
      ),
    db
      .prepare(
        "INSERT INTO group_members (group_id, account_id, role, status, joined_at) VALUES (?, ?, 'owner', 'active', ?)",
      )
      .bind(group.id, group.ownerId, group.at),
  ]);
}

/** A group's photo id (deleted groups too), or null. */
export const groupPhotoId = (env: Env, id: string) =>
  env.GROUPS_DB.prepare("SELECT photo_id FROM groups WHERE id = ?")
    .bind(id)
    .first<{ photo_id: string | null }>()
    .then((row) => row?.photo_id ?? null);

/** Changes the given columns of a group; nothing when there are none. */
export async function saveGroupChange(
  env: Env,
  id: string,
  change: Partial<
    Record<"name" | "about" | "rules" | "visibility" | "make" | "model" | "photo_id", string | null>
  >,
): Promise<void> {
  const columns = Object.keys(change) as (keyof typeof change)[];
  if (columns.length === 0) return;
  await env.GROUPS_DB.prepare(`UPDATE groups SET ${columns.map((c) => `${c} = ?`).join(", ")} WHERE id = ?`)
    .bind(...columns.map((c) => change[c] ?? null), id)
    .run();
}

export const softDeleteGroup = (env: Env, id: string, at: string) =>
  env.GROUPS_DB.prepare("UPDATE groups SET deleted_at = ? WHERE id = ?").bind(at, id).run();

/** `me`'s membership rows in these groups. */
export async function memberRowsIn(env: Env, me: string, groupIds: string[]) {
  const { results } = await env.GROUPS_DB.prepare(
    `SELECT group_id, account_id, role, status, muted_until FROM group_members
      WHERE account_id = ? AND group_id IN (${groupIds.map(() => "?").join(",")})`,
  )
    .bind(me, ...groupIds)
    .all<MemberRow & { group_id: string }>();
  return results;
}

/** Live groups `me` is in, invited to or asked to join, biggest first (at most 100). */
export async function groupRowsOfMember(env: Env, me: string): Promise<GroupRow[]> {
  const { results } = await env.GROUPS_DB.prepare(
    `SELECT ${GROUP_COLUMNS.split(", ")
      .map((c) => `g.${c}`)
      .join(", ")} FROM groups g
       JOIN group_members m ON m.group_id = g.id
      WHERE m.account_id = ? AND m.status IN ('active', 'invited', 'pending') AND g.deleted_at IS NULL
      ORDER BY g.member_count DESC LIMIT 100`,
  )
    .bind(me)
    .all<GroupRow>();
  return results;
}

/**
 * Live groups whose name contains `words`, or whose make, model or "make model" is `words`
 * (already lower case and LIKE-escaped), biggest first (at most 30).
 */
export async function groupRowsMatching(env: Env, words: string): Promise<GroupRow[]> {
  const { results } = await env.GROUPS_DB.prepare(
    `SELECT ${GROUP_COLUMNS} FROM groups WHERE deleted_at IS NULL
      AND (LOWER(name) LIKE ?1 ESCAPE '\\' OR make = ?2 OR model = ?2 OR (make || ' ' || model) = ?2)
      ORDER BY member_count DESC LIMIT 30`,
  )
    .bind(`%${words}%`, words)
    .all<GroupRow>();
  return results;
}

/** Live groups about these makes, biggest first (at most 15). */
export async function groupRowsOfMakes(env: Env, makes: string[]): Promise<GroupRow[]> {
  const { results } = await env.GROUPS_DB.prepare(
    `SELECT ${GROUP_COLUMNS} FROM groups WHERE deleted_at IS NULL AND make COLLATE NOCASE IN (${makes.map(() => "?").join(",")})
      ORDER BY member_count DESC LIMIT 15`,
  )
    .bind(...makes)
    .all<GroupRow>();
  return results;
}

/** The biggest live groups (at most 20). */
export async function biggestGroupRows(env: Env): Promise<GroupRow[]> {
  const { results } = await env.GROUPS_DB.prepare(
    `SELECT ${GROUP_COLUMNS} FROM groups WHERE deleted_at IS NULL ORDER BY member_count DESC LIMIT 20`,
  ).all<GroupRow>();
  return results;
}

/** Moves a group's member count by one (never below 0). */
const bumpMembers = (db: D1Database, id: string, by: 1 | -1) =>
  db.prepare("UPDATE groups SET member_count = MAX(0, member_count + ?) WHERE id = ?").bind(by, id);

/** Adds `me` as a member with this status (or changes their row), moving the count if `count`. */
export async function saveJoin(
  env: Env,
  groupId: string,
  me: string,
  status: "active" | "pending",
  at: string,
  count: boolean,
): Promise<void> {
  const db = env.GROUPS_DB;
  await db.batch([
    db
      .prepare(
        `INSERT INTO group_members (group_id, account_id, role, status, joined_at) VALUES (?, ?, 'member', ?, ?)
         ON CONFLICT (group_id, account_id) DO UPDATE SET status = excluded.status, joined_at = excluded.joined_at`,
      )
      .bind(groupId, me, status, at),
    ...(count ? [bumpMembers(db, groupId, 1)] : []),
  ]);
}

/** Removes someone's membership row, moving the count down if `count`, in one batch. */
export async function deleteMember(env: Env, groupId: string, accountId: string, count: boolean) {
  const db = env.GROUPS_DB;
  await db.batch([
    db.prepare("DELETE FROM group_members WHERE group_id = ? AND account_id = ?").bind(groupId, accountId),
    ...(count ? [bumpMembers(db, groupId, -1)] : []),
  ]);
}

/**
 * Members of a group with this status ("pending" also lists invites): owner, moderators, then
 * members, oldest first (at most 200).
 */
export async function memberRowsOf(
  env: Env,
  groupId: string,
  which: "active" | "pending" | "banned",
): Promise<MemberRow[]> {
  const { results } = await env.GROUPS_DB.prepare(
    `SELECT account_id, role, status, muted_until FROM group_members WHERE group_id = ? AND status ${which === "pending" ? "IN ('pending', 'invited')" : "= ?"}
      ORDER BY CASE role WHEN 'owner' THEN 0 WHEN 'moderator' THEN 1 ELSE 2 END, joined_at LIMIT 200`,
  )
    .bind(groupId, ...(which === "pending" ? [] : [which]))
    .all<MemberRow>();
  return results;
}

/** Makes a pending member active and moves the count, in one batch. */
export async function saveApproval(env: Env, groupId: string, accountId: string, at: string) {
  const db = env.GROUPS_DB;
  await db.batch([
    db
      .prepare(
        "UPDATE group_members SET status = 'active', joined_at = ? WHERE group_id = ? AND account_id = ?",
      )
      .bind(at, groupId, accountId),
    bumpMembers(db, groupId, 1),
  ]);
}

export const insertInvite = (env: Env, groupId: string, accountId: string, at: string) =>
  env.GROUPS_DB.prepare(
    "INSERT INTO group_members (group_id, account_id, role, status, joined_at) VALUES (?, ?, 'member', 'invited', ?)",
  )
    .bind(groupId, accountId, at)
    .run();

/** Bans someone (as a plain member), moving the count down if `count`, in one batch. */
export async function saveBan(env: Env, groupId: string, accountId: string, at: string, count: boolean) {
  const db = env.GROUPS_DB;
  await db.batch([
    db
      .prepare(
        `INSERT INTO group_members (group_id, account_id, role, status, joined_at) VALUES (?, ?, 'member', 'banned', ?)
         ON CONFLICT (group_id, account_id) DO UPDATE SET status = 'banned', role = 'member'`,
      )
      .bind(groupId, accountId, at),
    ...(count ? [bumpMembers(db, groupId, -1)] : []),
  ]);
}

export const saveMutedUntil = (env: Env, groupId: string, accountId: string, until: string | null) =>
  env.GROUPS_DB.prepare("UPDATE group_members SET muted_until = ? WHERE group_id = ? AND account_id = ?")
    .bind(until, groupId, accountId)
    .run();

export const saveRole = (env: Env, groupId: string, accountId: string, role: "moderator" | "member") =>
  env.GROUPS_DB.prepare("UPDATE group_members SET role = ? WHERE group_id = ? AND account_id = ?")
    .bind(role, groupId, accountId)
    .run();

/** Hands the group to a new owner; the old owner becomes a moderator. One batch. */
export async function saveNewOwner(env: Env, groupId: string, newOwner: string, oldOwner: string) {
  const db = env.GROUPS_DB;
  await db.batch([
    db
      .prepare("UPDATE group_members SET role = 'owner' WHERE group_id = ? AND account_id = ?")
      .bind(groupId, newOwner),
    db
      .prepare("UPDATE group_members SET role = 'moderator' WHERE group_id = ? AND account_id = ?")
      .bind(groupId, oldOwner),
    db.prepare("UPDATE groups SET owner_id = ? WHERE id = ?").bind(newOwner, groupId),
  ]);
}

/** Active owner and moderators of a group. */
export const moderatorIdsOf = (env: Env, groupId: string) =>
  env.GROUPS_DB.prepare(
    "SELECT account_id FROM group_members WHERE group_id = ? AND role IN ('owner', 'moderator') AND status = 'active'",
  )
    .bind(groupId)
    .all<{ account_id: string }>()
    .then((r) => r.results.map((row) => row.account_id));

/** A group's name (deleted groups too), or "". */
export const groupNameOf = (env: Env, id: string) =>
  env.GROUPS_DB.prepare("SELECT name FROM groups WHERE id = ?")
    .bind(id)
    .first<{ name: string }>()
    .then((row) => row?.name ?? "");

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

// ---------------------------------------------------------------- account removal and reports (ADR 0056)

/** Groups where `me` has a row with the owner role (`owner`), or any other role. */
export const groupIdsOfMember = (env: Env, me: string, owner: boolean) =>
  env.GROUPS_DB.prepare(
    `SELECT group_id FROM group_members WHERE account_id = ? AND role ${owner ? "=" : "!="} 'owner'`,
  )
    .bind(me)
    .all<{ group_id: string }>()
    .then((r) => r.results.map((row) => row.group_id));

/** The longest-standing active moderator, else the longest-standing active member, other than `me`. */
export const heirOfGroup = (env: Env, groupId: string, me: string) =>
  env.GROUPS_DB.prepare(
    `SELECT account_id FROM group_members
      WHERE group_id = ? AND account_id != ? AND status = 'active'
      ORDER BY CASE role WHEN 'moderator' THEN 0 ELSE 1 END, joined_at LIMIT 1`,
  )
    .bind(groupId, me)
    .first<{ account_id: string }>()
    .then((row) => row?.account_id ?? null);

/**
 * The owner leaves for good, in one batch: the heir becomes owner (one member less), or with no
 * heir the group is deleted; the owner's member row goes.
 */
export async function handOverGroupRows(
  env: Env,
  groupId: string,
  me: string,
  heir: string | null,
  now: string,
): Promise<void> {
  const db = env.GROUPS_DB;
  await db.batch([
    ...(heir
      ? [
          db
            .prepare("UPDATE group_members SET role = 'owner' WHERE group_id = ? AND account_id = ?")
            .bind(groupId, heir),
          db.prepare("UPDATE groups SET owner_id = ? WHERE id = ?").bind(heir, groupId),
          db.prepare("UPDATE groups SET member_count = MAX(0, member_count - 1) WHERE id = ?").bind(groupId),
        ]
      : [
          db
            .prepare("UPDATE groups SET deleted_at = COALESCE(deleted_at, ?) WHERE id = ?")
            .bind(now, groupId),
        ]),
    db.prepare("DELETE FROM group_members WHERE group_id = ? AND account_id = ?").bind(groupId, me),
  ]);
}

/** A live group's owner, name and about text. */
export const liveGroupForReport = (env: Env, id: string) =>
  env.GROUPS_DB.prepare(
    "SELECT owner_id, name, about, created_at FROM groups WHERE id = ? AND deleted_at IS NULL",
  )
    .bind(id)
    .first<{ owner_id: string; name: string; about: string; created_at: string }>();

/** Deletes a live group (an admin took it down). */
export async function softDeleteGroupRow(env: Env, id: string, now: string): Promise<void> {
  await env.GROUPS_DB.prepare("UPDATE groups SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL")
    .bind(now, id)
    .run();
}

// ---------------------------------------------------------------- data export (ADR 0057)

/** The groups someone owns and their memberships, as stored ("download my data"). */
export async function personalGroupRows(env: Env, me: string) {
  const [groupsOwned, groupMemberships] = await env.GROUPS_DB.batch<Record<string, unknown>>([
    env.GROUPS_DB.prepare("SELECT * FROM groups WHERE owner_id = ?").bind(me),
    env.GROUPS_DB.prepare("SELECT * FROM group_members WHERE account_id = ?").bind(me),
  ]);
  return { groupsOwned: groupsOwned!.results, groupMemberships: groupMemberships!.results };
}

/** Brings back a group an admin or the AI took down (an appeal or undo, ADR 0067). */
export async function restoreGroupRow(env: Env, id: string): Promise<void> {
  await env.GROUPS_DB.prepare("UPDATE groups SET deleted_at = NULL WHERE id = ? AND deleted_at IS NOT NULL")
    .bind(id)
    .run();
}
