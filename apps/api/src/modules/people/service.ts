import { PUBLIC_LINKS_VERSION } from "@revo/contracts";
import type {
  FollowState,
  PeoplePage,
  PersonResult,
  PersonSummary,
  Profile,
  UpdateProfileInput,
} from "@revo/contracts";
import type { SearchDoc } from "@revo/search";
import type { Env } from "../../env";
import type { PersonBlocked, PersonFollowed, UserRegistered } from "../../events";
import { newId } from "../../lib/crypto";
import { ApiError } from "../../lib/errors";
import { searchChanged } from "../search/events";
import { photoCdnUrl, variantBucket, type PhotoStore, type PhotoType } from "../../lib/photos";
import { sharedCache } from "../../lib/edge-cache";
import { nowIso } from "../../lib/time";
import { postsCountOf } from "../posts/public";
import {
  avatarPhotoIdOf,
  avatarRows,
  blockedByRows,
  blockedEitherWayIds,
  blockExistsBetween,
  displayNameRows,
  followExists,
  followRows,
  insertRegisteredProfile,
  peopleByPrefix,
  profileRowById,
  profileRowByUsername,
  profileRowsByIds,
  profileRowsByIdsFor,
  profileShown,
  profileViewRows,
  saveAvatarPhotoId,
  saveBlockChange,
  saveFollowChange,
  saveProfileChange,
  searchRowById,
  searchRowsAfter,
  shownNameRows,
  type ProfileRow,
  type SearchRow,
} from "./repository";

const toProfile = (row: ProfileRow, followedByMe = false, blockedByMe = false): Profile => ({
  id: row.id,
  username: row.username,
  displayName: row.display_name,
  bio: row.bio,
  joinedAt: row.created_at,
  followersCount: row.followers_count,
  followingCount: row.following_count,
  followedByMe,
  blockedByMe,
  avatarUrl: row.avatar_photo_id ? `/api/v1/photos/${row.avatar_photo_id}` : null,
});

/** Someone's profile by username, as `me` sees it: the same rules as by id (blocks too). */
export async function findByUsername(env: Env, username: string, me: string): Promise<Profile> {
  const row = await profileRowByUsername(env, username.toLowerCase());
  if (!row) throw ApiError.notFound("No such person");
  return profileFor(env, row.id, me);
}

export async function findById(env: Env, id: string): Promise<Profile | null> {
  const row = await profileRowById(env, id);
  return row ? toProfile(row) : null;
}

const STILL_SETTING_UP = "Your profile is still being set up. Try again in a moment.";

/** My own profile with my post count (GET /people/me). */
export async function myProfile(env: Env, me: string): Promise<Profile> {
  const profile = await findById(env, me);
  if (!profile) throw ApiError.notFound(STILL_SETTING_UP);
  return { ...profile, postsCount: await postsCountOf(env, profile.id), isMe: true };
}

/** Someone's profile as I see it, with their post count. */
export async function profilePage(env: Env, id: string, me: string): Promise<Profile> {
  const profile = await profileFor(env, id, me);
  return { ...profile, postsCount: await postsCountOf(env, profile.id), isMe: profile.id === me };
}

/** One person's display name ("" if there is no profile), hidden profiles too. */
export async function displayNameOf(env: Env, id: string): Promise<string> {
  return (await displayNameRows(env, [id]))[0]?.display_name ?? "";
}

/** Display names by id (hidden profiles too), for admin lists. */
export async function displayNames(env: Env, ids: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map();
  return new Map((await displayNameRows(env, unique)).map((r) => [r.id, r.display_name]));
}

export async function updateProfile(env: Env, id: string, input: UpdateProfileInput): Promise<Profile> {
  if (!(await profileShown(env, id))) throw ApiError.notFound(STILL_SETTING_UP);
  // The change and "look again" for search, in one transaction.
  const row = await saveProfileChange(
    env,
    id,
    { displayName: input.displayName ?? null, bio: input.bio ?? null, at: nowIso() },
    searchChanged("person", id),
  );
  if (!row) throw ApiError.notFound(STILL_SETTING_UP);
  return toProfile(row);
}

/**
 * Applies user.registered exactly once: the event id is recorded in the same transaction,
 * so a redelivered message changes nothing.
 */
export async function applyUserRegistered(env: Env, event: UserRegistered): Promise<boolean> {
  const choice = event.data.publicLinks;
  return insertRegisteredProfile(
    env,
    event,
    event.data,
    nowIso(),
    choice === undefined ? undefined : { allowed: choice, version: PUBLIC_LINKS_VERSION },
  );
}

// ---------------------------------------------------------------- following

/** A profile as someone else sees it, with "do I follow them". */
export async function profileFor(env: Env, id: string, me: string): Promise<Profile> {
  const { row, follows, blockers } = await profileViewRows(env, id, me);
  // Someone who blocked you looks like they don't exist.
  if (!row || blockers.includes(id)) throw ApiError.notFound("No such person");
  return toProfile(row, follows, blockers.includes(me));
}

/** Everyone `me` blocked or was blocked by (both ways), for hiding them from lists. */
export async function blockedSet(env: Env, me: string): Promise<Set<string>> {
  return new Set(await blockedEitherWayIds(env, me));
}

/** True when either of the two has blocked the other. Other modules ask this before letting them meet. */
export async function blockedBetween(env: Env, a: string, b: string): Promise<boolean> {
  return blockExistsBetween(env, a, b);
}

/**
 * Block or unblock. Blocking also ends follows both ways. The block, the follow changes, both
 * people's counts and the events are saved in one batch; doing it twice changes nothing.
 */
export async function setBlock(env: Env, me: string, targetId: string, blocking: boolean): Promise<string[]> {
  if (me === targetId) throw ApiError.validation({ person: "follow.self" });
  if (!(await profileShown(env, targetId))) throw ApiError.notFound("No such person");
  const occurredAt = nowIso();
  const blocked: PersonBlocked = {
    id: newId(),
    type: "person.blocked",
    version: 1,
    occurredAt,
    data: { blockerId: me, blockedId: targetId, blocking },
  };
  // Blocking ends follows both ways.
  const unfollows = blocking
    ? (
        [
          [me, targetId],
          [targetId, me],
        ] as const
      ).map(([followerId, followeeId]) => {
        const event: PersonFollowed = {
          id: newId(),
          type: "person.followed",
          version: 1,
          occurredAt,
          data: { followerId, followeeId, following: false },
        };
        return { followerId, followeeId, event };
      })
    : [];
  await saveBlockChange(env, { me, targetId, blocking, at: occurredAt, event: blocked, unfollows });
  return [blocked.id, ...unfollows.map((u) => u.event.id)];
}

/**
 * Follow or unfollow. The follow row, both counts and the person.followed event are saved in one
 * batch. The counts move by the rows the follow change touched (SQLite's changes()), so following
 * twice changes nothing and a popular person's followers are never counted again one by one.
 */
export async function setFollow(
  env: Env,
  me: string,
  targetId: string,
  following: boolean,
  followerName?: string,
): Promise<{ state: FollowState; eventId: string }> {
  if (me === targetId) throw ApiError.validation({ person: "follow.self" });
  if (!(await profileShown(env, targetId))) throw ApiError.notFound("No such person");
  if (following && (await blockedBetween(env, me, targetId))) throw ApiError.blocked();
  const now = nowIso();
  const event: PersonFollowed = {
    id: newId(),
    type: "person.followed",
    version: 1,
    occurredAt: now,
    data: { followerId: me, followeeId: targetId, following, followerName },
  };
  const count = await saveFollowChange(env, { me, targetId, following, at: now, event });
  return { state: { followersCount: count, followedByMe: following }, eventId: event.id };
}

/**
 * Followers (who follows them) or following (whom they follow), as `me` sees them, newest
 * first, 30 a page. With a block between `me` and the person, the list is empty, as it is for
 * someone who doesn't exist; people with a block with `me` are left out. A bad cursor starts over.
 */
export async function listFollows(
  env: Env,
  id: string,
  direction: "followers" | "following",
  me: string,
  cursor?: string,
): Promise<PeoplePage> {
  const PAGE = 30;
  if (id !== me && (await blockedBetween(env, me, id))) return { items: [], nextCursor: null };
  const results = await followRows(env, id, direction, followCursor(cursor), PAGE + 1, me);
  const rows = results.slice(0, PAGE);
  const last = rows.at(-1);
  return {
    items: rows.map((row): PersonSummary => ({
      id: row.id,
      username: row.username,
      displayName: row.display_name,
    })),
    nextCursor: results.length > PAGE && last ? btoa(`${last.created_at}|${last.other}`) : null,
  };
}

/** A follow-list cursor ("created_at|id" in base64), or null when there is none or it is bad. */
function followCursor(cursor: string | undefined): [string, string] | null {
  if (!cursor) return null;
  try {
    const [at, id] = atob(cursor).split("|");
    return at && id ? [at, id] : null;
  } catch {
    return null;
  }
}

/**
 * Suggestions while typing an @mention: names or usernames starting with the text. People with a
 * block with `me` (either way) never show.
 */
export async function searchPeople(env: Env, me: string, query: string): Promise<PersonSummary[]> {
  const prefix = query.trim().replace(/^@/, "").toLowerCase();
  if (!prefix) return [];
  const results = await peopleByPrefix(env, prefix, me);
  return results.map((row) => ({ id: row.id, username: row.username, displayName: row.display_name }));
}

// ---------------------------------------------------------------- profile pictures

/** Sets a new profile picture; the old one is deleted. */
export async function setAvatar(
  env: Env,
  photos: PhotoStore,
  id: string,
  photo: { bytes: ArrayBuffer; type: PhotoType },
): Promise<Profile> {
  const old = await avatarPhotoIdOf(env, id);
  if (old === undefined) throw ApiError.notFound(STILL_SETTING_UP);
  const photoId = await photos.put(photo.bytes, photo.type);
  const row = await saveAvatarPhotoId(env, id, photoId, nowIso());
  if (old) await photos.delete(old);
  return toProfile(row!);
}

export async function removeAvatar(env: Env, photos: PhotoStore, id: string): Promise<Profile> {
  const old = await avatarPhotoIdOf(env, id);
  const row = await saveAvatarPhotoId(env, id, null, nowIso());
  if (!row) throw ApiError.notFound("No profile");
  if (old) await photos.delete(old);
  return toProfile(row);
}

/** The current profile picture's photo id, for the avatar link that every name uses. */
export async function avatarPhotoId(env: Env, id: string): Promise<string | null> {
  return (await avatarPhotoIdOf(env, id)) ?? null;
}

/**
 * Where GET /avatars/:id sends the browser, or null when there is no picture. Which photo is
 * someone's avatar is kept 5 minutes so most avatars skip the database. 320 px is sharp enough
 * for every avatar size on a phone. With a photo domain the browser goes straight there; a copy
 * not made yet comes through the Worker once.
 */
export async function avatarLocation(
  env: Env,
  id: string,
  ask: { version: string; direct: boolean; wait: (work: Promise<unknown>) => void },
): Promise<string | null> {
  const { photoId, onCdn } = await sharedCache(
    env,
    `avatars/v1/${encodeURIComponent(id)}?v=${encodeURIComponent(ask.version)}`,
    300,
    async () => {
      const photoId = await avatarPhotoId(env, id);
      // Whether the small copy is already on the photo domain; if not, the Worker makes it.
      const onCdn = !!photoId && !!(await variantBucket(env).head(`variants/${photoId}/320.webp`));
      return { photoId, onCdn };
    },
    ask.wait,
  );
  if (!photoId) return null;
  const cdn = photoCdnUrl(env);
  return cdn && onCdn && !ask.direct
    ? `${cdn}/variants/${photoId}/320.webp`
    : `/api/v1/photos/${photoId}?w=320`;
}

/** Profile picture addresses for many people in one query (null: no picture). */
export async function avatarUrls(env: Env, ids: string[]): Promise<Map<string, string | null>> {
  const unique = [...new Set(ids)].slice(0, 200);
  if (unique.length === 0) return new Map();
  const results = await avatarRows(env, unique);
  const found = new Map(
    results.map((row) => [row.id, row.avatar_photo_id ? `/api/v1/photos/${row.avatar_photo_id}` : null]),
  );
  return new Map(unique.map((id) => [id, found.get(id) ?? null]));
}

// ---------------------------------------------------------------- search (ADR 0017)

/**
 * People by id, in the given order. With `viewer` (search results), people with a block with
 * the viewer, either way, are left out.
 */
export async function peopleByIds(env: Env, ids: string[], viewer?: string): Promise<PersonResult[]> {
  if (ids.length === 0) return [];
  const results = viewer ? await profileRowsByIdsFor(env, ids, viewer) : await profileRowsByIds(env, ids);
  const byId = new Map(results.map((row) => [row.id, row]));
  return ids.flatMap((id) => {
    const row = byId.get(id);
    if (!row) return [];
    const profile = toProfile(row);
    return [
      {
        id: profile.id,
        username: profile.username,
        displayName: profile.displayName,
        bio: profile.bio,
        avatarUrl: profile.avatarUrl,
        followersCount: profile.followersCount,
      },
    ];
  });
}

const toSearchDoc = (row: SearchRow): SearchDoc => ({
  kind: "person",
  id: row.id,
  text: [row.display_name, row.username, row.bio].filter(Boolean).join("\n"),
  boost: row.followers_count,
  createdAt: row.created_at,
});

export async function personSearchDoc(env: Env, id: string): Promise<SearchDoc | null> {
  const row = await searchRowById(env, id);
  return row ? toSearchDoc(row) : null;
}

export async function personSearchDocs(env: Env, after: string | null, limit: number) {
  const results = await searchRowsAfter(env, after, limit);
  const last = results.at(-1);
  return { docs: results.map(toSearchDoc), cursor: last ? `${last.created_at}|${last.id}` : after };
}

/** The people I blocked, newest first (Settings › Blocked). Only ever returned to me. */
export async function listBlocked(env: Env, me: string): Promise<PersonSummary[]> {
  return (await blockedByRows(env, me)).map((row) => ({
    id: row.id,
    username: row.username,
    displayName: row.display_name,
  }));
}

// ---------------------------------------------------------------- asked by other modules (ADR 0053)

/** Whether someone has a profile that isn't hidden. */
export function personShown(env: Env, id: string): Promise<boolean> {
  return profileShown(env, id);
}

/** Display names of shown (not hidden) profiles, by id. */
export async function shownDisplayNames(env: Env, ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  return new Map((await shownNameRows(env, ids)).map((r) => [r.id, r.display_name]));
}

/** Whether `follower` follows `followee`. */
export function isFollowing(env: Env, follower: string, followee: string): Promise<boolean> {
  return followExists(env, follower, followee);
}
