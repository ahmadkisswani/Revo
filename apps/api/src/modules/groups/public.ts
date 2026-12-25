/**
 * What other modules may ask the groups module (ADR 0053): a module reads only its own database,
 * so others call these instead of querying groups themselves.
 */
import type { Env } from "../../env";
import { nowIso } from "../../lib/time";
import {
  groupIdsOfMember,
  handOverGroupRows,
  heirOfGroup,
  liveGroupForReport,
  softDeleteGroupRow,
} from "./repository";
import { restoreGroupRow } from "./repository";
import { personalGroupRows } from "./repository";
import { leaveGroup } from "./service";

/**
 * A leaving account leaves every group: as a member through `leaveGroup` (counts stay right);
 * groups they own pass to the longest-standing moderator, else the longest-standing member, so
 * other people's group doesn't vanish. A group with nobody else in it is deleted.
 */
export async function leaveAllGroups(env: Env, me: string): Promise<void> {
  for (const groupId of await groupIdsOfMember(env, me, false))
    await leaveGroup(env, me, groupId).catch(() => undefined);
  for (const groupId of await groupIdsOfMember(env, me, true)) {
    const heir = await heirOfGroup(env, groupId, me);
    await handOverGroupRows(env, groupId, me, heir, nowIso());
  }
}

/** A live group someone reports: its owner, name and about text (null if gone). */
export async function groupForReport(env: Env, id: string) {
  const row = await liveGroupForReport(env, id);
  return row && { ownerId: row.owner_id, name: row.name, about: row.about, createdAt: row.created_at };
}

/** An admin takes a reported group down (ADR 0031). */
export function adminRemoveGroup(env: Env, id: string): Promise<void> {
  return softDeleteGroupRow(env, id, nowIso());
}

/** The groups someone owns and their memberships, for "download my data" (ADR 0057). */
export function personalGroupsData(env: Env, me: string) {
  return personalGroupRows(env, me);
}

/** Brings back a group the AI took down by mistake (ADR 0067). */
export function adminRestoreGroup(env: Env, id: string): Promise<void> {
  return restoreGroupRow(env, id);
}
