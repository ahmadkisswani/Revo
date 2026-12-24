import type {
  Group,
  GroupInput,
  GroupMember,
  GroupMemberAction,
  GroupRole,
  GroupStatus,
  GroupUpdateInput,
} from "@revo/contracts";
import type { Env } from "../../env";
import { newId } from "../../lib/crypto";
import { ApiError } from "../../lib/errors";
import { garageMakes } from "../garage/public";
import { avatarUrls, blockedSet } from "../people/service";
import { photoStore } from "../../lib/photos";
import { groupsOpenToPostFor, groupVisibilityRow, moderatedGroupIdsOf } from "./repository";

interface GroupRow {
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
interface MemberRow {
  account_id: string;
  role: GroupRole;
  status: GroupStatus;
  muted_until: string | null;
}

const now = () => new Date().toISOString();
const GROUP_COLUMNS =
  "id, name, about, rules, make, model, visibility, photo_id, owner_id, member_count, created_at";

async function findGroup(env: Env, id: string): Promise<GroupRow> {
  const row = await env.GROUPS_DB.prepare(
    `SELECT ${GROUP_COLUMNS} FROM groups WHERE id = ? AND deleted_at IS NULL`,
  )
    .bind(id)
    .first<GroupRow>();
  if (!row) throw ApiError.notFound("No such group");
  return row;
}

async function membership(env: Env, groupId: string, me: string): Promise<MemberRow | null> {
  return env.GROUPS_DB.prepare(
    "SELECT account_id, role, status, muted_until FROM group_members WHERE group_id = ? AND account_id = ?",
  )
    .bind(groupId, me)
    .first<MemberRow>();
}

const isActive = (m: MemberRow | null) => m?.status === "active";
const isMod = (m: MemberRow | null) => isActive(m) && (m!.role === "owner" || m!.role === "moderator");
const isMuted = (m: MemberRow | null) => !!m?.muted_until && m.muted_until > now();

function toGroup(row: GroupRow, m: MemberRow | null): Group {
  return {
    id: row.id,
    name: row.name,
    about: row.about,
    rules: row.rules,
    make: row.make,
    model: row.model,
    visibility: row.visibility,
    photoUrl: row.photo_id ? `/api/v1/photos/${row.photo_id}` : null,
    memberCount: row.member_count,
    createdAt: row.created_at,
    me:
      m && m.status !== "banned"
        ? {
            role: m.role,
            status: m.status,
            mutedUntil: m.muted_until,
            muted: isMuted(m),
            canModerate: isMod(m),
          }
        : null,
    canRead: row.visibility === "public" || isActive(m),
  };
}

// ---------------------------------------------------------------- used by posts (ADR 0030)

/** Whether `me` may see a group's posts: public groups, or an active member (never if banned). */
export async function canReadGroup(env: Env, me: string, groupId: string): Promise<boolean> {
  const row = await env.GROUPS_DB.prepare("SELECT visibility FROM groups WHERE id = ? AND deleted_at IS NULL")
    .bind(groupId)
    .first<{ visibility: string }>();
  if (!row) return false;
  const m = await membership(env, groupId, me);
  if (m?.status === "banned") return false;
  return row.visibility === "public" || isActive(m);
}

/** Posting needs an active membership that isn't muted. */
export async function assertCanPost(env: Env, me: string, groupId: string): Promise<void> {
  await findGroup(env, groupId);
  const m = await membership(env, groupId, me);
  if (!isActive(m)) throw ApiError.forbidden("Join the group to post");
  if (isMuted(m)) throw ApiError.forbidden("You are muted in this group");
}

export async function isGroupModerator(env: Env, me: string, groupId: string): Promise<boolean> {
  return isMod(await membership(env, groupId, me));
}

/** Groups someone is an active member of (For you shows their posts). */
export async function myGroupIds(env: Env, me: string): Promise<string[]> {
  const { results } = await env.GROUPS_DB.prepare(
    "SELECT group_id FROM group_members WHERE account_id = ? AND status = 'active' LIMIT 200",
  )
    .bind(me)
    .all<{ group_id: string }>();
  return results.map((row) => row.group_id);
}

// ---------------------------------------------------------------- groups

export async function createGroup(env: Env, me: string, input: GroupInput): Promise<Group> {
  const id = newId();
  const at = now();
  await env.GROUPS_DB.batch([
    env.GROUPS_DB.prepare(
      `INSERT INTO groups (id, name, about, rules, make, model, visibility, owner_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      id,
      input.name,
      input.about ?? "",
      input.rules ?? "",
      input.make?.toLowerCase() || null,
      input.model?.toLowerCase() || null,
      input.visibility,
      me,
      at,
    ),
    env.GROUPS_DB.prepare(
      "INSERT INTO group_members (group_id, account_id, role, status, joined_at) VALUES (?, ?, 'owner', 'active', ?)",
    ).bind(id, me, at),
  ]);
  return getGroup(env, me, id);
}

export async function getGroup(env: Env, me: string, id: string): Promise<Group> {
  const [row, m] = await Promise.all([findGroup(env, id), membership(env, id, me)]);
  return toGroup(row, m);
}

/** Moderators edit the text and photo; only the owner changes public/private. */
export async function updateGroup(
  env: Env,
  me: string,
  id: string,
  input: GroupUpdateInput,
  /** A new photo, or null to remove it. The old photo is deleted from storage. */
  photoId?: string | null,
): Promise<Group> {
  const m = await membership(env, id, me);
  if (!isMod(m)) throw ApiError.notFound("No such group");
  const oldPhoto =
    photoId !== undefined
      ? (
          await env.GROUPS_DB.prepare("SELECT photo_id FROM groups WHERE id = ?")
            .bind(id)
            .first<{ photo_id: string | null }>()
        )?.photo_id
      : null;
  if (input.visibility && m!.role !== "owner") throw ApiError.forbidden("Only the owner can change this");
  const sets: string[] = [];
  const values: (string | null)[] = [];
  for (const [key, column] of [
    ["name", "name"],
    ["about", "about"],
    ["rules", "rules"],
    ["visibility", "visibility"],
  ] as const) {
    if (input[key] !== undefined) {
      sets.push(`${column} = ?`);
      values.push(input[key] as string);
    }
  }
  for (const key of ["make", "model"] as const) {
    if (input[key] !== undefined) {
      sets.push(`${key} = ?`);
      values.push(input[key]?.toLowerCase() || null);
    }
  }
  if (photoId !== undefined) {
    sets.push("photo_id = ?");
    values.push(photoId);
  }
  if (sets.length)
    await env.GROUPS_DB.prepare(`UPDATE groups SET ${sets.join(", ")} WHERE id = ?`)
      .bind(...values, id)
      .run();
  if (oldPhoto && oldPhoto !== photoId) await photoStore(env).delete(oldPhoto);
  return getGroup(env, me, id);
}

/** The owner can delete the group: it disappears, and so do its posts from everyone's view. */
export async function deleteGroup(env: Env, me: string, id: string): Promise<void> {
  const m = await membership(env, id, me);
  if (m?.role !== "owner" || !isActive(m)) throw ApiError.notFound("No such group");
  await env.GROUPS_DB.prepare("UPDATE groups SET deleted_at = ? WHERE id = ?").bind(now(), id).run();
}

async function withMe(env: Env, me: string, rows: GroupRow[]): Promise<Group[]> {
  if (rows.length === 0) return [];
  const { results } = await env.GROUPS_DB.prepare(
    `SELECT group_id, account_id, role, status, muted_until FROM group_members
      WHERE account_id = ? AND group_id IN (${rows.map(() => "?").join(",")})`,
  )
    .bind(me, ...rows.map((row) => row.id))
    .all<MemberRow & { group_id: string }>();
  const mine = new Map(results.map((row) => [row.group_id, row]));
  return rows.map((row) => toGroup(row, mine.get(row.id) ?? null));
}

export async function myGroups(env: Env, me: string): Promise<Group[]> {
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
  return withMe(env, me, results);
}

/**
 * Find groups by name or car (search), or, with no words, suggestions: groups about the makes
 * in your garage first, then the biggest. Groups whose owner you blocked (or who blocked you) are left out.
 */
export async function findGroups(env: Env, me: string, q?: string): Promise<Group[]> {
  const words = (q ?? "")
    .trim()
    .toLowerCase()
    .replace(/[\\%_]/g, (m) => `\\${m}`);
  let rows: GroupRow[];
  if (words) {
    rows = (
      await env.GROUPS_DB.prepare(
        `SELECT ${GROUP_COLUMNS} FROM groups WHERE deleted_at IS NULL
          AND (LOWER(name) LIKE ?1 ESCAPE '\\' OR make = ?2 OR model = ?2 OR (make || ' ' || model) = ?2)
          ORDER BY member_count DESC LIMIT 30`,
      )
        .bind(`%${words}%`, words)
        .all<GroupRow>()
    ).results;
  } else {
    const makes = await garageMakes(env, me);
    const byMake = makes.length
      ? (
          await env.GROUPS_DB.prepare(
            `SELECT ${GROUP_COLUMNS} FROM groups WHERE deleted_at IS NULL AND make COLLATE NOCASE IN (${makes.map(() => "?").join(",")})
              ORDER BY member_count DESC LIMIT 15`,
          )
            .bind(...makes)
            .all<GroupRow>()
        ).results
      : [];
    const popular = (
      await env.GROUPS_DB.prepare(
        `SELECT ${GROUP_COLUMNS} FROM groups WHERE deleted_at IS NULL ORDER BY member_count DESC LIMIT 20`,
      ).all<GroupRow>()
    ).results;
    rows = [...new Map([...byMake, ...popular].map((row) => [row.id, row])).values()].slice(0, 30);
  }
  const blocked = await blockedSet(env, me);
  return withMe(
    env,
    me,
    rows.filter((row) => !blocked.has(row.owner_id)),
  );
}

// ---------------------------------------------------------------- membership

const bump = (env: Env, id: string, by: 1 | -1) =>
  env.GROUPS_DB.prepare("UPDATE groups SET member_count = MAX(0, member_count + ?) WHERE id = ?").bind(
    by,
    id,
  );

/** Join: public groups at once, private ones ask the moderators (an invite counts as a yes). */
export async function joinGroup(env: Env, me: string, id: string): Promise<Group> {
  const row = await findGroup(env, id);
  const m = await membership(env, id, me);
  if (m?.status === "banned") throw ApiError.forbidden("You can't join this group");
  if (isActive(m) || m?.status === "pending") return toGroup(row, m);
  const active = row.visibility === "public" || m?.status === "invited";
  await env.GROUPS_DB.batch([
    env.GROUPS_DB.prepare(
      `INSERT INTO group_members (group_id, account_id, role, status, joined_at) VALUES (?, ?, 'member', ?, ?)
       ON CONFLICT (group_id, account_id) DO UPDATE SET status = excluded.status, joined_at = excluded.joined_at`,
    ).bind(id, me, active ? "active" : "pending", now()),
    ...(active ? [bump(env, id, 1)] : []),
  ]);
  return getGroup(env, me, id);
}

/** Leave (or take back a request). The owner hands the group over first. */
export async function leaveGroup(env: Env, me: string, id: string): Promise<void> {
  const m = await membership(env, id, me);
  if (!m || m.status === "banned") return;
  if (m.role === "owner") throw ApiError.conflict("Give the group to someone else first");
  await env.GROUPS_DB.batch([
    env.GROUPS_DB.prepare("DELETE FROM group_members WHERE group_id = ? AND account_id = ?").bind(id, me),
    ...(isActive(m) ? [bump(env, id, -1)] : []),
  ]);
}

/** Members (active ones for everyone who can read; moderators also see requests, invites, bans). */
export async function listMembers(
  env: Env,
  me: string,
  id: string,
  which: "active" | "pending" | "banned",
): Promise<GroupMember[]> {
  const row = await findGroup(env, id);
  const m = await membership(env, id, me);
  if (which !== "active" && !isMod(m)) throw ApiError.notFound("No such group");
  if (row.visibility === "private" && !isActive(m)) throw ApiError.notFound("No such group");
  const { results } = await env.GROUPS_DB.prepare(
    `SELECT account_id, role, status, muted_until FROM group_members WHERE group_id = ? AND status ${which === "pending" ? "IN ('pending', 'invited')" : "= ?"}
      ORDER BY CASE role WHEN 'owner' THEN 0 WHEN 'moderator' THEN 1 ELSE 2 END, joined_at LIMIT 200`,
  )
    .bind(id, ...(which === "pending" ? [] : [which]))
    .all<MemberRow>();
  const ids = results.map((r) => r.account_id);
  const [avatars, names] = await Promise.all([
    avatarUrls(env, ids),
    ids.length
      ? env.PEOPLE_DB.prepare(
          `SELECT id, display_name FROM profiles WHERE id IN (${ids.map(() => "?").join(",")})`,
        )
          .bind(...ids)
          .all<{ id: string; display_name: string }>()
          .then((r) => new Map(r.results.map((p) => [p.id, p.display_name])))
      : new Map<string, string>(),
  ]);
  return results.map((r) => ({
    id: r.account_id,
    name: names.get(r.account_id) ?? "",
    avatarUrl: avatars.get(r.account_id) ?? null,
    role: r.role,
    status: r.status,
    mutedUntil: r.muted_until,
    muted: isMuted(r),
    actions: actionsOn(m, me, r),
  }));
}

export type ModAction =
  | "approve"
  | "reject"
  | "invite"
  | "remove"
  | "ban"
  | "unban"
  | "mute"
  | "unmute"
  | "moderator"
  | "member"
  | "owner";

/**
 * What moderators (and the owner) can do to someone in the group. Moderators act on members;
 * only the owner acts on moderators, makes moderators, or hands the group over.
 */
export async function moderate(
  env: Env,
  me: string,
  id: string,
  target: string,
  action: ModAction,
  hours = 24,
): Promise<void> {
  const group = await findGroup(env, id);
  const mine = await membership(env, id, me);
  if (!isMod(mine)) throw ApiError.notFound("No such group");
  if (target === me) throw ApiError.validation({ target: "group.self" });
  const theirs = await membership(env, id, target);
  const ownerOnly =
    action === "moderator" || action === "member" || action === "owner" || theirs?.role === "moderator";
  if (ownerOnly && mine!.role !== "owner") throw ApiError.forbidden("Only the owner can do this");
  if (theirs?.role === "owner") throw ApiError.forbidden("The owner can't be changed");
  const db = env.GROUPS_DB;
  const at = now();
  const set = (sql: string, ...args: unknown[]) => db.prepare(sql).bind(...args);
  const wasActive = isActive(theirs);

  switch (action) {
    case "approve":
      if (theirs?.status !== "pending") throw ApiError.conflict("No request to approve");
      await db.batch([
        set(
          "UPDATE group_members SET status = 'active', joined_at = ? WHERE group_id = ? AND account_id = ?",
          at,
          id,
          target,
        ),
        bump(env, id, 1),
      ]);
      return;
    case "reject":
      if (theirs?.status !== "pending") throw ApiError.conflict("No request to reject");
      await set("DELETE FROM group_members WHERE group_id = ? AND account_id = ?", id, target).run();
      return;
    case "invite": {
      if (theirs) return;
      const person = await env.PEOPLE_DB.prepare(
        "SELECT 1 AS ok FROM profiles WHERE id = ? AND hidden_at IS NULL",
      )
        .bind(target)
        .first();
      if (!person || (await blockedSet(env, me)).has(target)) throw ApiError.notFound("No such person");
      await set(
        "INSERT INTO group_members (group_id, account_id, role, status, joined_at) VALUES (?, ?, 'member', 'invited', ?)",
        id,
        target,
        at,
      ).run();
      return;
    }
    case "remove":
      if (!theirs) return;
      await db.batch([
        set("DELETE FROM group_members WHERE group_id = ? AND account_id = ?", id, target),
        ...(wasActive ? [bump(env, id, -1)] : []),
      ]);
      return;
    case "ban":
      // Banned people can't see a private group, post, or join again (until unbanned).
      await db.batch([
        set(
          `INSERT INTO group_members (group_id, account_id, role, status, joined_at) VALUES (?, ?, 'member', 'banned', ?)
           ON CONFLICT (group_id, account_id) DO UPDATE SET status = 'banned', role = 'member'`,
          id,
          target,
          at,
        ),
        ...(wasActive ? [bump(env, id, -1)] : []),
      ]);
      return;
    case "unban":
      if (theirs?.status === "banned")
        await set("DELETE FROM group_members WHERE group_id = ? AND account_id = ?", id, target).run();
      return;
    case "mute":
    case "unmute": {
      if (!wasActive) throw ApiError.conflict("Not a member");
      const until =
        action === "mute"
          ? new Date(Date.now() + Math.min(Math.max(hours, 1), 24 * 30) * 3_600_000).toISOString()
          : null;
      await set(
        "UPDATE group_members SET muted_until = ? WHERE group_id = ? AND account_id = ?",
        until,
        id,
        target,
      ).run();
      return;
    }
    case "moderator":
    case "member":
      if (!wasActive) throw ApiError.conflict("Not a member");
      await set(
        "UPDATE group_members SET role = ? WHERE group_id = ? AND account_id = ?",
        action,
        id,
        target,
      ).run();
      return;
    case "owner":
      if (!wasActive) throw ApiError.conflict("Not a member");
      await db.batch([
        set("UPDATE group_members SET role = 'owner' WHERE group_id = ? AND account_id = ?", id, target),
        set("UPDATE group_members SET role = 'moderator' WHERE group_id = ? AND account_id = ?", id, me),
        set("UPDATE groups SET owner_id = ? WHERE id = ?", target, group.id),
      ]);
      return;
  }
}

// ---------------------------------------------------------------- share into groups (ADR 0051)

/** Groups `me` may post in now (active member, not muted), for the share sheet; `q` filters by name. */
export async function groupsICanPostIn(env: Env, me: string, q?: string) {
  const words = (q ?? "").trim().slice(0, 60);
  const rows = await groupsOpenToPostFor(env, me, now(), words || null, 50);
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    photoUrl: row.photo_id ? `/api/v1/photos/${row.photo_id}` : null,
    visibility: row.visibility,
  }));
}

/** Whether a group is private (posts in it must stay in it), public, or gone (null). */
export function groupVisibility(env: Env, id: string) {
  return groupVisibilityRow(env, id);
}

// ---------------------------------------------------------------- decided here for the apps (ADR 0054)

/** Of these groups, the ones `me` moderates (so they may delete posts there), in one query. */
export async function groupsIModerate(env: Env, me: string, groupIds: string[]): Promise<Set<string>> {
  const unique = [...new Set(groupIds)];
  if (unique.length === 0) return new Set();
  return new Set(await moderatedGroupIdsOf(env, me, unique));
}

/**
 * What a moderator (or the owner) may do to one person in the member lists, in menu order; the
 * same rules `moderate` checks. Moderators act on members; only the owner acts on moderators,
 * makes moderators or hands the group over; nobody acts on themselves or on the owner.
 */
function actionsOn(mine: MemberRow | null, me: string, theirs: MemberRow): GroupMemberAction[] {
  if (!isMod(mine) || theirs.account_id === me || theirs.role === "owner") return [];
  const owner = mine!.role === "owner";
  if (theirs.role === "moderator" && !owner) return [];
  if (theirs.status === "pending") return ["approve", "reject"];
  if (theirs.status === "invited") return [];
  if (theirs.status === "banned") return ["unban"];
  return [
    isMuted(theirs) ? "unmute" : "mute",
    "remove",
    "ban",
    ...(owner ? ([theirs.role === "moderator" ? "member" : "moderator", "owner"] as const) : []),
  ];
}

/** Group suggestions and search (GET /groups): suggestions leave out groups I'm already in. */
export async function discoverGroups(env: Env, me: string, q?: string): Promise<Group[]> {
  const groups = await findGroups(env, me, q);
  return q?.trim() ? groups : groups.filter((group) => !group.me);
}
