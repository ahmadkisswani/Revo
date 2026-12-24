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
import { outboxInsert } from "../../lib/outbox";
import { searchChanged } from "../search/events";
import type { PhotoStore, PhotoType } from "../../lib/photos";
import { nowIso } from "../../lib/time";

interface ProfileRow {
  id: string;
  username: string;
  display_name: string;
  bio: string | null;
  created_at: string;
  followers_count: number;
  following_count: number;
  avatar_photo_id: string | null;
}

const PROFILE_COLUMNS =
  "id, username, display_name, bio, created_at, followers_count, following_count, avatar_photo_id";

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

export async function findByUsername(env: Env, username: string): Promise<Profile> {
  const row = await env.PEOPLE_DB.prepare(
    `SELECT ${PROFILE_COLUMNS} FROM profiles WHERE username = ? AND hidden_at IS NULL`,
  )
    .bind(username.toLowerCase())
    .first<ProfileRow>();
  if (!row) throw ApiError.notFound("No one with that username");
  return toProfile(row);
}

export async function findById(env: Env, id: string): Promise<Profile | null> {
  const row = await env.PEOPLE_DB.prepare(
    `SELECT ${PROFILE_COLUMNS} FROM profiles WHERE id = ? AND hidden_at IS NULL`,
  )
    .bind(id)
    .first<ProfileRow>();
  return row ? toProfile(row) : null;
}

export async function updateProfile(env: Env, id: string, input: UpdateProfileInput): Promise<Profile> {
  const db = env.PEOPLE_DB;
  const exists = await db
    .prepare("SELECT 1 FROM profiles WHERE id = ? AND hidden_at IS NULL")
    .bind(id)
    .first();
  if (!exists) throw ApiError.notFound("Your profile is still being set up. Try again in a moment.");
  // The change and "look again" for search, in one transaction.
  const [updated] = await db.batch<ProfileRow>([
    db
      .prepare(
        `UPDATE profiles
            SET display_name = COALESCE(?, display_name),
                bio = COALESCE(?, bio),
                updated_at = ?
          WHERE id = ?
          RETURNING ${PROFILE_COLUMNS}`,
      )
      .bind(input.displayName ?? null, input.bio ?? null, nowIso(), id),
    outboxInsert(db, searchChanged("person", id)),
  ]);
  const row = updated?.results[0];
  if (!row) throw ApiError.notFound("Your profile is still being set up. Try again in a moment.");
  return toProfile(row);
}

/**
 * Applies user.registered exactly once: the event id is recorded in the same transaction,
 * so a redelivered message changes nothing.
 */
export async function applyUserRegistered(env: Env, event: UserRegistered): Promise<boolean> {
  const now = nowIso();
  const [marker] = await env.PEOPLE_DB.batch([
    env.PEOPLE_DB.prepare(
      "INSERT INTO processed_events (event_id, processed_at) VALUES (?, ?) ON CONFLICT (event_id) DO NOTHING",
    ).bind(event.id, now),
    env.PEOPLE_DB.prepare(
      `INSERT INTO profiles (id, username, display_name, bio, created_at, updated_at)
       VALUES (?, ?, ?, NULL, ?, ?)
       ON CONFLICT (id) DO NOTHING`,
    ).bind(event.data.accountId, event.data.username, event.data.displayName, event.occurredAt, now),
  ]);
  return (marker?.meta.changes ?? 0) > 0;
}

// ---------------------------------------------------------------- following

/** A profile as someone else sees it, with "do I follow them". */
export async function profileFor(env: Env, id: string, me: string): Promise<Profile> {
  const db = env.PEOPLE_DB;
  const [profile, follow, blocked] = await db.batch([
    db.prepare(`SELECT ${PROFILE_COLUMNS} FROM profiles WHERE id = ? AND hidden_at IS NULL`).bind(id),
    db.prepare("SELECT 1 AS yes FROM follows WHERE follower_id = ? AND followee_id = ?").bind(me, id),
    db
      .prepare(
        "SELECT blocker_id FROM blocks WHERE (blocker_id = ?1 AND blocked_id = ?2) OR (blocker_id = ?2 AND blocked_id = ?1)",
      )
      .bind(me, id),
  ]);
  const row = profile?.results[0] as ProfileRow | undefined;
  const blockers = ((blocked?.results ?? []) as { blocker_id: string }[]).map((r) => r.blocker_id);
  // Someone who blocked you looks like they don't exist.
  if (!row || blockers.includes(id)) throw ApiError.notFound("No such person");
  return toProfile(row, (follow?.results.length ?? 0) > 0, blockers.includes(me));
}

/** True when either of the two has blocked the other. Other modules ask this before letting them meet. */
/** Everyone `me` blocked or was blocked by (both ways), for hiding them from lists. */
export async function blockedSet(env: Env, me: string): Promise<Set<string>> {
  const { results } = await env.PEOPLE_DB.prepare(
    "SELECT blocked_id AS id FROM blocks WHERE blocker_id = ?1 UNION SELECT blocker_id FROM blocks WHERE blocked_id = ?1",
  )
    .bind(me)
    .all<{ id: string }>();
  return new Set(results.map((row) => row.id));
}

export async function blockedBetween(env: Env, a: string, b: string): Promise<boolean> {
  const row = await env.PEOPLE_DB.prepare(
    "SELECT 1 FROM blocks WHERE (blocker_id = ?1 AND blocked_id = ?2) OR (blocker_id = ?2 AND blocked_id = ?1) LIMIT 1",
  )
    .bind(a, b)
    .first();
  return row !== null;
}

/**
 * Block or unblock. Blocking also ends follows both ways. The block, the follow changes, both
 * people's counts and the events are saved in one batch; doing it twice changes nothing.
 */
export async function setBlock(env: Env, me: string, targetId: string, blocking: boolean): Promise<string[]> {
  if (me === targetId) throw ApiError.validation({ person: "follow.self" });
  const db = env.PEOPLE_DB;
  const target = await db
    .prepare("SELECT id FROM profiles WHERE id = ? AND hidden_at IS NULL")
    .bind(targetId)
    .first();
  if (!target) throw ApiError.notFound("No such person");
  const occurredAt = nowIso();
  const blocked: PersonBlocked = {
    id: newId(),
    type: "person.blocked",
    version: 1,
    occurredAt,
    data: { blockerId: me, blockedId: targetId, blocking },
  };
  const statements: D1PreparedStatement[] = [
    blocking
      ? db
          .prepare(
            "INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING",
          )
          .bind(me, targetId, occurredAt)
      : db.prepare("DELETE FROM blocks WHERE blocker_id = ? AND blocked_id = ?").bind(me, targetId),
    outboxInsert(db, blocked),
  ];
  const events = [blocked.id];
  if (blocking) {
    for (const [followerId, followeeId] of [
      [me, targetId],
      [targetId, me],
    ] as const) {
      const unfollow: PersonFollowed = {
        id: newId(),
        type: "person.followed",
        version: 1,
        occurredAt,
        data: { followerId, followeeId, following: false },
      };
      statements.push(
        db
          .prepare("DELETE FROM follows WHERE follower_id = ? AND followee_id = ?")
          .bind(followerId, followeeId),
        outboxInsert(db, unfollow),
      );
      events.push(unfollow.id);
    }
    for (const id of [me, targetId]) {
      statements.push(
        db
          .prepare(
            `UPDATE profiles SET
               followers_count = (SELECT COUNT(*) FROM follows WHERE followee_id = ?1),
               following_count = (SELECT COUNT(*) FROM follows WHERE follower_id = ?1)
             WHERE id = ?1`,
          )
          .bind(id),
      );
    }
  }
  await db.batch(statements);
  return events;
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
  const target = await env.PEOPLE_DB.prepare("SELECT id FROM profiles WHERE id = ? AND hidden_at IS NULL")
    .bind(targetId)
    .first();
  if (!target) throw ApiError.notFound("No such person");
  if (following && (await blockedBetween(env, me, targetId))) throw ApiError.blocked();
  const db = env.PEOPLE_DB;
  const now = nowIso();
  const event: PersonFollowed = {
    id: newId(),
    type: "person.followed",
    version: 1,
    occurredAt: now,
    data: { followerId: me, followeeId: targetId, following, followerName },
  };
  const results = await db.batch([
    following
      ? db
          .prepare(
            "INSERT INTO follows (follower_id, followee_id, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING",
          )
          .bind(me, targetId, now)
      : db.prepare("DELETE FROM follows WHERE follower_id = ? AND followee_id = ?").bind(me, targetId),
    // Straight after the follow change, in one statement, so changes() is that change for both rows.
    db
      .prepare(
        `UPDATE profiles SET
           followers_count = MAX(0, followers_count + CASE WHEN id = ?1 THEN ?3 * changes() ELSE 0 END),
           following_count = MAX(0, following_count + CASE WHEN id = ?2 THEN ?3 * changes() ELSE 0 END)
         WHERE id IN (?1, ?2)`,
      )
      .bind(targetId, me, following ? 1 : -1),
    outboxInsert(db, event),
    db.prepare("SELECT followers_count FROM profiles WHERE id = ?").bind(targetId),
  ]);
  const count = (results[3]?.results[0] as { followers_count: number } | undefined)?.followers_count ?? 0;
  return { state: { followersCount: count, followedByMe: following }, eventId: event.id };
}

/** Followers (who follows them) or following (whom they follow), newest first, 30 a page. */
export async function listFollows(
  env: Env,
  id: string,
  direction: "followers" | "following",
  cursor?: string,
): Promise<PeoplePage> {
  const PAGE = 30;
  const [mine, theirs] =
    direction === "followers"
      ? (["followee_id", "follower_id"] as const)
      : (["follower_id", "followee_id"] as const);
  const after = cursor ? atob(cursor).split("|") : null;
  const { results } = await env.PEOPLE_DB.prepare(
    `SELECT p.id, p.username, p.display_name, f.created_at, f.${theirs} AS other
       FROM follows f JOIN profiles p ON p.id = f.${theirs}
      WHERE f.${mine} = ? ${after ? `AND (f.created_at < ? OR (f.created_at = ? AND f.${theirs} < ?))` : ""}
      ORDER BY f.created_at DESC, f.${theirs} DESC
      LIMIT ?`,
  )
    .bind(id, ...(after ? [after[0], after[0], after[1]] : []), PAGE + 1)
    .all<{ id: string; username: string; display_name: string; created_at: string; other: string }>();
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

/** Suggestions while typing an @mention: names or usernames starting with the text. */
export async function searchPeople(env: Env, query: string): Promise<PersonSummary[]> {
  const prefix = query.trim().replace(/^@/, "").toLowerCase();
  if (!prefix) return [];
  // Prefix as a range ("ab" ≤ x < "ab\uffff") so both lookups use an index instead of reading
  // every profile. Usernames are lower case; names compare without case (NOCASE).
  const end = `${prefix}\uffff`;
  const { results } = await env.PEOPLE_DB.prepare(
    `SELECT id, username, display_name, followers_count FROM (
       SELECT id, username, display_name, followers_count FROM profiles
        WHERE username >= ?1 AND username < ?2 AND hidden_at IS NULL ORDER BY followers_count DESC LIMIT 8)
     UNION
     SELECT id, username, display_name, followers_count FROM (
       SELECT id, username, display_name, followers_count FROM profiles
        WHERE display_name >= ?1 COLLATE NOCASE AND display_name < ?2 COLLATE NOCASE AND hidden_at IS NULL
        ORDER BY followers_count DESC LIMIT 8)
     ORDER BY followers_count DESC LIMIT 8`,
  )
    .bind(prefix, end)
    .all<{ id: string; username: string; display_name: string }>();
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
  const old = await env.PEOPLE_DB.prepare("SELECT avatar_photo_id FROM profiles WHERE id = ?")
    .bind(id)
    .first<{ avatar_photo_id: string | null }>();
  if (!old) throw ApiError.notFound("Your profile is still being set up. Try again in a moment.");
  const photoId = await photos.put(photo.bytes, photo.type);
  const row = await env.PEOPLE_DB.prepare(
    `UPDATE profiles SET avatar_photo_id = ?, updated_at = ? WHERE id = ? RETURNING ${PROFILE_COLUMNS}`,
  )
    .bind(photoId, nowIso(), id)
    .first<ProfileRow>();
  if (old.avatar_photo_id) await photos.delete(old.avatar_photo_id);
  return toProfile(row!);
}

export async function removeAvatar(env: Env, photos: PhotoStore, id: string): Promise<Profile> {
  const old = await env.PEOPLE_DB.prepare("SELECT avatar_photo_id FROM profiles WHERE id = ?")
    .bind(id)
    .first<{ avatar_photo_id: string | null }>();
  const row = await env.PEOPLE_DB.prepare(
    `UPDATE profiles SET avatar_photo_id = NULL, updated_at = ? WHERE id = ? RETURNING ${PROFILE_COLUMNS}`,
  )
    .bind(nowIso(), id)
    .first<ProfileRow>();
  if (!row) throw ApiError.notFound("No profile");
  if (old?.avatar_photo_id) await photos.delete(old.avatar_photo_id);
  return toProfile(row);
}

/** The current profile picture's photo id, for the avatar link that every name uses. */
export async function avatarPhotoId(env: Env, id: string): Promise<string | null> {
  const row = await env.PEOPLE_DB.prepare("SELECT avatar_photo_id FROM profiles WHERE id = ?")
    .bind(id)
    .first<{ avatar_photo_id: string | null }>();
  return row?.avatar_photo_id ?? null;
}

/** Profile picture addresses for many people in one query (null: no picture). */
export async function avatarUrls(env: Env, ids: string[]): Promise<Map<string, string | null>> {
  const unique = [...new Set(ids)].slice(0, 200);
  if (unique.length === 0) return new Map();
  const { results } = await env.PEOPLE_DB.prepare(
    `SELECT id, avatar_photo_id FROM profiles WHERE id IN (${unique.map(() => "?").join(",")})`,
  )
    .bind(...unique)
    .all<{ id: string; avatar_photo_id: string | null }>();
  const found = new Map(
    results.map((row) => [row.id, row.avatar_photo_id ? `/api/v1/photos/${row.avatar_photo_id}` : null]),
  );
  return new Map(unique.map((id) => [id, found.get(id) ?? null]));
}

// ---------------------------------------------------------------- search (ADR 0017)

/** People by id for search results, in the given order. */
export async function peopleByIds(env: Env, ids: string[]): Promise<PersonResult[]> {
  if (ids.length === 0) return [];
  const { results } = await env.PEOPLE_DB.prepare(
    `SELECT ${PROFILE_COLUMNS} FROM profiles WHERE hidden_at IS NULL AND id IN (${ids.map(() => "?").join(",")})`,
  )
    .bind(...ids)
    .all<ProfileRow>();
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

type SearchRow = Pick<
  ProfileRow,
  "id" | "username" | "display_name" | "bio" | "followers_count" | "created_at"
>;
const toSearchDoc = (row: SearchRow): SearchDoc => ({
  kind: "person",
  id: row.id,
  text: [row.display_name, row.username, row.bio].filter(Boolean).join("\n"),
  boost: row.followers_count,
  createdAt: row.created_at,
});
const SEARCH_COLUMNS = "id, username, display_name, bio, followers_count, created_at";

export async function personSearchDoc(env: Env, id: string): Promise<SearchDoc | null> {
  const row = await env.PEOPLE_DB.prepare(
    `SELECT ${SEARCH_COLUMNS} FROM profiles WHERE id = ? AND hidden_at IS NULL`,
  )
    .bind(id)
    .first<SearchRow>();
  return row ? toSearchDoc(row) : null;
}

export async function personSearchDocs(env: Env, after: string | null, limit: number) {
  const { results } = await env.PEOPLE_DB.prepare(
    `SELECT ${SEARCH_COLUMNS} FROM profiles WHERE hidden_at IS NULL AND (?1 IS NULL OR created_at || '|' || id > ?1)
      ORDER BY created_at, id LIMIT ?2`,
  )
    .bind(after, limit)
    .all<SearchRow>();
  const last = results.at(-1);
  return { docs: results.map(toSearchDoc), cursor: last ? `${last.created_at}|${last.id}` : after };
}

/** The people I blocked, newest first (Settings › Blocked). Only ever returned to me. */
export async function listBlocked(env: Env, me: string): Promise<PersonSummary[]> {
  const { results } = await env.PEOPLE_DB.prepare(
    `SELECT p.id, p.username, p.display_name
       FROM blocks b JOIN profiles p ON p.id = b.blocked_id
      WHERE b.blocker_id = ?
      ORDER BY b.created_at DESC, b.rowid DESC
      LIMIT 500`,
  )
    .bind(me)
    .all<{ id: string; username: string; display_name: string }>();
  return results.map((row) => ({ id: row.id, username: row.username, displayName: row.display_name }));
}
