/**
 * What other modules may ask the people module (ADR 0053): a module reads only its own database,
 * so others call these (or exported service functions) instead of querying people themselves.
 */
import type { Env } from "../../env";
import {
  avatarPhotoIdOf,
  erasePersonRows,
  followeeIdsOf,
  profileForReport,
  setProfileHiddenRow,
} from "./repository";
import { setFollow } from "./service";
import { saveProfileChange } from "./repository";
import { nowIso } from "../../lib/time";
import { searchChanged } from "../search/events";

/** Unfollows everyone a leaving account follows, through `setFollow`, so counts stay right. */
export async function unfollowEveryone(env: Env, me: string): Promise<void> {
  for (const followee of await followeeIdsOf(env, me))
    await setFollow(env, me, followee, false).catch(() => undefined);
}

/**
 * Erases a leaving account's profile, follows, blocks, private details, notes and suggestion
 * hides (their followers' "following" counts go down by one). Returns the profile photo to delete.
 */
export async function eraseAccountProfile(env: Env, me: string): Promise<string | null> {
  const avatar = (await avatarPhotoIdOf(env, me)) ?? null;
  await erasePersonRows(env, me);
  return avatar;
}

/** Hides (a time) or shows (null) a profile. */
export function setProfileHidden(env: Env, accountId: string, at: string | null): Promise<void> {
  return setProfileHiddenRow(env, accountId, at);
}

/** A profile someone reports: name, username and bio (null if there is none). */
export async function profileForReportOf(env: Env, id: string) {
  const row = await profileForReport(env, id);
  return row && { displayName: row.display_name, username: row.username, bio: row.bio };
}

/** Clears a reported bio the AI found a problem in (ADR 0067); name and username stay. */
export async function adminClearBio(env: Env, id: string): Promise<void> {
  await saveProfileChange(env, id, { displayName: null, bio: "", at: nowIso() }, searchChanged("person", id));
}

// ---------------------------------------------------------------- public links (ADR 0073)

export { publicPerson } from "./public-links";
export { blockedBetween } from "./service";
