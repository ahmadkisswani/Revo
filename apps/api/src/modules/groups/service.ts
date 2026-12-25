import type { Group, GroupInput, GroupMember, GroupMemberAction, GroupUpdateInput } from "@revo/contracts";
import type { Env } from "../../env";
import { newId } from "../../lib/crypto";
import { ApiError } from "../../lib/errors";
import { garageMakes } from "../garage/public";
import { avatarUrls, blockedSet, displayNames, personShown } from "../people/service";
import { photoStore } from "../../lib/photos";
import {
  activeGroupIdsOf,
  biggestGroupRows,
  deleteMember,
  groupPhotoId,
  groupRow,
  groupRowsMatching,
  groupRowsOfMakes,
  groupRowsOfMember,
  groupsOpenToPostFor,
  groupVisibilityRow,
  insertGroup,
  insertInvite,
  memberRow,
  memberRowsIn,
  memberRowsOf,
  moderatedGroupIdsOf,
  saveApproval,
  saveBan,
  saveGroupChange,
  saveJoin,
  saveMutedUntil,
  saveNewOwner,
  saveRole,
  softDeleteGroup,
  type GroupRow,
  type MemberRow,
} from "./repository";

const now = () => new Date().toISOString();

async function findGroup(env: Env, id: string): Promise<GroupRow> {
  const row = await groupRow(env, id);
  if (!row) throw ApiError.notFound("No such group");
  return row;
}

async function membership(env: Env, groupId: string, me: string): Promise<MemberRow | null> {
  return memberRow(env, groupId, me);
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
  const visibility = await groupVisibilityRow(env, groupId);
  if (!visibility) return false;
  const m = await membership(env, groupId, me);
  if (m?.status === "banned") return false;
  return visibility === "public" || isActive(m);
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
  return activeGroupIdsOf(env, me);
}

// ---------------------------------------------------------------- groups

export async function createGroup(env: Env, me: string, input: GroupInput): Promise<Group> {
  const id = newId();
  await insertGroup(env, {
    id,
    name: input.name,
    about: input.about ?? "",
    rules: input.rules ?? "",
    make: input.make?.toLowerCase() || null,
    model: input.model?.toLowerCase() || null,
    visibility: input.visibility,
    ownerId: me,
    at: now(),
  });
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
  const oldPhoto = photoId !== undefined ? await groupPhotoId(env, id) : null;
  if (input.visibility && m!.role !== "owner") throw ApiError.forbidden("Only the owner can change this");
  const change: Parameters<typeof saveGroupChange>[2] = {};
  for (const key of ["name", "about", "rules", "visibility"] as const) {
    if (input[key] !== undefined) change[key] = input[key] as string;
  }
  // Make and model are kept in lower case, so search and suggestions match any spelling.
  for (const key of ["make", "model"] as const) {
    if (input[key] !== undefined) change[key] = input[key]?.toLowerCase() || null;
  }
  if (photoId !== undefined) change.photo_id = photoId;
  await saveGroupChange(env, id, change);
  if (oldPhoto && oldPhoto !== photoId) await photoStore(env).delete(oldPhoto);
  return getGroup(env, me, id);
}

/** The owner can delete the group: it disappears, and so do its posts from everyone's view. */
export async function deleteGroup(env: Env, me: string, id: string): Promise<void> {
  const m = await membership(env, id, me);
  if (m?.role !== "owner" || !isActive(m)) throw ApiError.notFound("No such group");
  await softDeleteGroup(env, id, now());
}

async function withMe(env: Env, me: string, rows: GroupRow[]): Promise<Group[]> {
  if (rows.length === 0) return [];
  const results = await memberRowsIn(
    env,
    me,
    rows.map((row) => row.id),
  );
  const mine = new Map(results.map((row) => [row.group_id, row]));
  return rows.map((row) => toGroup(row, mine.get(row.id) ?? null));
}

export async function myGroups(env: Env, me: string): Promise<Group[]> {
  return withMe(env, me, await groupRowsOfMember(env, me));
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
    rows = await groupRowsMatching(env, words);
  } else {
    const makes = await garageMakes(env, me);
    const byMake = makes.length ? await groupRowsOfMakes(env, makes) : [];
    const popular = await biggestGroupRows(env);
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

/** Join: public groups at once, private ones ask the moderators (an invite counts as a yes). */
export async function joinGroup(env: Env, me: string, id: string): Promise<Group> {
  const row = await findGroup(env, id);
  const m = await membership(env, id, me);
  if (m?.status === "banned") throw ApiError.forbidden("You can't join this group");
  if (isActive(m) || m?.status === "pending") return toGroup(row, m);
  const active = row.visibility === "public" || m?.status === "invited";
  await saveJoin(env, id, me, active ? "active" : "pending", now(), active);
  return getGroup(env, me, id);
}

/** Leave (or take back a request). The owner hands the group over first. */
export async function leaveGroup(env: Env, me: string, id: string): Promise<void> {
  const m = await membership(env, id, me);
  if (!m || m.status === "banned") return;
  if (m.role === "owner") throw ApiError.conflict("Give the group to someone else first");
  await deleteMember(env, id, me, isActive(m));
}

/**
 * Members (active ones for everyone who can read; moderators also see requests, invites, bans).
 * For members who aren't moderators, people with a block with `me` (either way) are left out
 * (ADR 0063). Moderators see everyone, so a moderator who blocked a troll can still remove, ban,
 * approve, reject or unban them.
 */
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
  const [rows, blocked] = await Promise.all([
    memberRowsOf(env, id, which),
    isMod(m) ? new Set<string>() : blockedSet(env, me),
  ]);
  const results = rows.filter((r) => !blocked.has(r.account_id));
  const ids = results.map((r) => r.account_id);
  const [avatars, names] = await Promise.all([avatarUrls(env, ids), displayNames(env, ids)]);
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
  const at = now();
  const wasActive = isActive(theirs);

  switch (action) {
    case "approve":
      if (theirs?.status !== "pending") throw ApiError.conflict("No request to approve");
      await saveApproval(env, id, target, at);
      return;
    case "reject":
      if (theirs?.status !== "pending") throw ApiError.conflict("No request to reject");
      await deleteMember(env, id, target, false);
      return;
    case "invite": {
      if (theirs) return;
      if (!(await personShown(env, target)) || (await blockedSet(env, me)).has(target))
        throw ApiError.notFound("No such person");
      await insertInvite(env, id, target, at);
      return;
    }
    case "remove":
      if (!theirs) return;
      await deleteMember(env, id, target, wasActive);
      return;
    case "ban":
      // Banned people can't see a private group, post, or join again (until unbanned).
      await saveBan(env, id, target, at, wasActive);
      return;
    case "unban":
      if (theirs?.status === "banned") await deleteMember(env, id, target, false);
      return;
    case "mute":
    case "unmute": {
      if (!wasActive) throw ApiError.conflict("Not a member");
      const until =
        action === "mute"
          ? new Date(Date.now() + Math.min(Math.max(hours, 1), 24 * 30) * 3_600_000).toISOString()
          : null;
      await saveMutedUntil(env, id, target, until);
      return;
    }
    case "moderator":
    case "member":
      if (!wasActive) throw ApiError.conflict("Not a member");
      await saveRole(env, id, target, action);
      return;
    case "owner":
      if (!wasActive) throw ApiError.conflict("Not a member");
      await saveNewOwner(env, group.id, target, me);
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
