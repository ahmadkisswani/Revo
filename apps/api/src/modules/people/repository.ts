import type { Gender } from "@revo/contracts";
import type { Env } from "../../env";
import type { RevoEvent } from "../../events";
import { outboxInsert } from "../../lib/outbox";

/**
 * All SQL of the people module (ADR 0052). No rules here: the service decides who may do what;
 * these functions only read and write rows.
 */

export interface ProfileRow {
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

// ---------------------------------------------------------------- profiles

export const profileRowByUsername = (env: Env, username: string) =>
  env.PEOPLE_DB.prepare(`SELECT ${PROFILE_COLUMNS} FROM profiles WHERE username = ? AND hidden_at IS NULL`)
    .bind(username)
    .first<ProfileRow>();

export const profileRowById = (env: Env, id: string) =>
  env.PEOPLE_DB.prepare(`SELECT ${PROFILE_COLUMNS} FROM profiles WHERE id = ? AND hidden_at IS NULL`)
    .bind(id)
    .first<ProfileRow>();

/** Shown profiles by id, in no order. */
export const profileRowsByIds = (env: Env, ids: string[]) =>
  env.PEOPLE_DB.prepare(
    `SELECT ${PROFILE_COLUMNS} FROM profiles WHERE hidden_at IS NULL AND id IN (SELECT value FROM json_each(?))`,
  )
    .bind(JSON.stringify(ids))
    .all<ProfileRow>()
    .then((r) => r.results);

export const profileShown = async (env: Env, id: string) =>
  (await env.PEOPLE_DB.prepare("SELECT 1 FROM profiles WHERE id = ? AND hidden_at IS NULL")
    .bind(id)
    .first()) !== null;

/** Changes name and bio (null keeps the old one) and asks search to look again, in one batch. */
export async function saveProfileChange(
  env: Env,
  id: string,
  change: { displayName: string | null; bio: string | null; at: string },
  searchEvent: RevoEvent,
): Promise<ProfileRow | null> {
  const db = env.PEOPLE_DB;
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
      .bind(change.displayName, change.bio, change.at, id),
    outboxInsert(db, searchEvent),
  ]);
  return updated?.results[0] ?? null;
}

/** Records the event id and makes the profile, once. True the first time. */
export async function insertRegisteredProfile(
  env: Env,
  event: { id: string; occurredAt: string },
  profile: { accountId: string; username: string; displayName: string },
  now: string,
  /** The public links answer given at sign-up (ADR 0073), with the version of the text shown. */
  publicLinks?: { allowed: boolean; version: number },
): Promise<boolean> {
  const db = env.PEOPLE_DB;
  const [marker] = await db.batch([
    db
      .prepare(
        "INSERT INTO processed_events (event_id, processed_at) VALUES (?, ?) ON CONFLICT (event_id) DO NOTHING",
      )
      .bind(event.id, now),
    db
      .prepare(
        `INSERT INTO profiles (id, username, display_name, bio, created_at, updated_at)
       VALUES (?, ?, ?, NULL, ?, ?)
       ON CONFLICT (id) DO NOTHING`,
      )
      .bind(profile.accountId, profile.username, profile.displayName, event.occurredAt, now),
    ...(publicLinks
      ? [
          db
            .prepare(
              `INSERT INTO public_links (account_id, allowed, decided_at, version) VALUES (?, ?, ?, ?)
               ON CONFLICT (account_id) DO NOTHING`,
            )
            .bind(profile.accountId, publicLinks.allowed ? 1 : 0, event.occurredAt, publicLinks.version),
        ]
      : []),
  ]);
  return (marker?.meta.changes ?? 0) > 0;
}

/** Names by id, hidden profiles too (admin lists). */
export const displayNameRows = (env: Env, ids: string[]) =>
  env.PEOPLE_DB.prepare(`SELECT id, display_name FROM profiles WHERE id IN (SELECT value FROM json_each(?))`)
    .bind(JSON.stringify(ids))
    .all<{ id: string; display_name: string }>()
    .then((r) => r.results);

// ---------------------------------------------------------------- profile view, follows, blocks

/** The profile, whether `me` follows it, and who blocked whom between the two — one round trip. */
export async function profileViewRows(env: Env, id: string, me: string) {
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
  return {
    row: profile?.results[0] as ProfileRow | undefined,
    follows: (follow?.results.length ?? 0) > 0,
    blockers: ((blocked?.results ?? []) as { blocker_id: string }[]).map((r) => r.blocker_id),
  };
}

/** Everyone `me` blocked or was blocked by. */
export const blockedEitherWayIds = (env: Env, me: string) =>
  env.PEOPLE_DB.prepare(
    "SELECT blocked_id AS id FROM blocks WHERE blocker_id = ?1 UNION SELECT blocker_id FROM blocks WHERE blocked_id = ?1",
  )
    .bind(me)
    .all<{ id: string }>()
    .then((r) => r.results.map((row) => row.id));

export const blockExistsBetween = async (env: Env, a: string, b: string) =>
  (await env.PEOPLE_DB.prepare(
    "SELECT 1 FROM blocks WHERE (blocker_id = ?1 AND blocked_id = ?2) OR (blocker_id = ?2 AND blocked_id = ?1) LIMIT 1",
  )
    .bind(a, b)
    .first()) !== null;

/**
 * Saves a block or unblock with its event. A block also ends follows both ways (with their
 * events) and recounts both people's follows. All in one batch.
 */
export async function saveBlockChange(
  env: Env,
  change: {
    me: string;
    targetId: string;
    blocking: boolean;
    at: string;
    event: RevoEvent;
    unfollows: { followerId: string; followeeId: string; event: RevoEvent }[];
  },
) {
  const db = env.PEOPLE_DB;
  const { me, targetId } = change;
  const statements: D1PreparedStatement[] = [
    change.blocking
      ? db
          .prepare(
            "INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING",
          )
          .bind(me, targetId, change.at)
      : db.prepare("DELETE FROM blocks WHERE blocker_id = ? AND blocked_id = ?").bind(me, targetId),
    outboxInsert(db, change.event),
  ];
  for (const unfollow of change.unfollows) {
    statements.push(
      db
        .prepare("DELETE FROM follows WHERE follower_id = ? AND followee_id = ?")
        .bind(unfollow.followerId, unfollow.followeeId),
      outboxInsert(db, unfollow.event),
    );
  }
  if (change.unfollows.length > 0) {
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
}

/**
 * Saves a follow or unfollow, both counts and its event in one batch; returns the followee's
 * follower count after. The counts move by the rows the follow change touched (SQLite's
 * changes()), so following twice changes nothing.
 */
export async function saveFollowChange(
  env: Env,
  change: { me: string; targetId: string; following: boolean; at: string; event: RevoEvent },
): Promise<number> {
  const db = env.PEOPLE_DB;
  const { me, targetId, following } = change;
  const results = await db.batch([
    following
      ? db
          .prepare(
            "INSERT INTO follows (follower_id, followee_id, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING",
          )
          .bind(me, targetId, change.at)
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
    outboxInsert(db, change.event),
    db.prepare("SELECT followers_count FROM profiles WHERE id = ?").bind(targetId),
  ]);
  return (results[3]?.results[0] as { followers_count: number } | undefined)?.followers_count ?? 0;
}

export interface FollowRow {
  id: string;
  username: string;
  display_name: string;
  created_at: string;
  other: string;
}

/**
 * SQL that is true when `person` and `viewer` have no block between them, either way. `viewer`
 * is a numbered parameter (like "?9"), so it can be bound once and used many times.
 */
const noBlockWith = (person: string, viewer: string) =>
  `NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = ${viewer} AND b.blocked_id = ${person})
                                          OR (b.blocker_id = ${person} AND b.blocked_id = ${viewer}))`;

/**
 * One page of followers or following, newest first, after the (created_at, id) cursor. Hidden
 * profiles (suspended, or waiting for deletion) and people with a block between them and
 * `viewer` are left out in the query, so pages stay full.
 */
export function followRows(
  env: Env,
  id: string,
  direction: "followers" | "following",
  after: [string, string] | null,
  limit: number,
  viewer: string,
) {
  const [mine, theirs] =
    direction === "followers"
      ? (["followee_id", "follower_id"] as const)
      : (["follower_id", "followee_id"] as const);
  return env.PEOPLE_DB.prepare(
    `SELECT p.id, p.username, p.display_name, f.created_at, f.${theirs} AS other
       FROM follows f JOIN profiles p ON p.id = f.${theirs}
      WHERE f.${mine} = ?1 AND p.hidden_at IS NULL AND ${noBlockWith("p.id", "?2")}
        ${after ? `AND (f.created_at < ?4 OR (f.created_at = ?4 AND f.${theirs} < ?5))` : ""}
      ORDER BY f.created_at DESC, f.${theirs} DESC
      LIMIT ?3`,
  )
    .bind(id, viewer, limit, ...(after ? [after[0], after[1]] : []))
    .all<FollowRow>()
    .then((r) => r.results);
}

/**
 * Up to 8 shown people whose username or name starts with the prefix, most followed first,
 * without anyone who has a block with `viewer`. Prefix as a range ("ab" ≤ x < "ab\uffff") so
 * both lookups use an index.
 */
export const peopleByPrefix = (env: Env, prefix: string, viewer: string) =>
  env.PEOPLE_DB.prepare(
    `SELECT id, username, display_name, followers_count FROM (
       SELECT id, username, display_name, followers_count FROM profiles
        WHERE username >= ?1 AND username < ?2 AND hidden_at IS NULL AND ${noBlockWith("id", "?3")}
        ORDER BY followers_count DESC LIMIT 8)
     UNION
     SELECT id, username, display_name, followers_count FROM (
       SELECT id, username, display_name, followers_count FROM profiles
        WHERE display_name >= ?1 COLLATE NOCASE AND display_name < ?2 COLLATE NOCASE AND hidden_at IS NULL
          AND ${noBlockWith("id", "?3")}
        ORDER BY followers_count DESC LIMIT 8)
     ORDER BY followers_count DESC LIMIT 8`,
  )
    .bind(prefix, `${prefix}\uffff`, viewer)
    .all<{ id: string; username: string; display_name: string }>()
    .then((r) => r.results);

/** The people I blocked, newest first. */
export const blockedByRows = (env: Env, me: string) =>
  env.PEOPLE_DB.prepare(
    `SELECT p.id, p.username, p.display_name
       FROM blocks b JOIN profiles p ON p.id = b.blocked_id
      WHERE b.blocker_id = ?
      ORDER BY b.created_at DESC, b.rowid DESC
      LIMIT 500`,
  )
    .bind(me)
    .all<{ id: string; username: string; display_name: string }>()
    .then((r) => r.results);

// ---------------------------------------------------------------- profile pictures

/** undefined: no profile row at all; null: a profile without a picture. */
export const avatarPhotoIdOf = (env: Env, id: string) =>
  env.PEOPLE_DB.prepare("SELECT avatar_photo_id FROM profiles WHERE id = ?")
    .bind(id)
    .first<{ avatar_photo_id: string | null }>()
    .then((row) => (row ? row.avatar_photo_id : undefined));

export const saveAvatarPhotoId = (env: Env, id: string, photoId: string | null, at: string) =>
  env.PEOPLE_DB.prepare(
    `UPDATE profiles SET avatar_photo_id = ?, updated_at = ? WHERE id = ? RETURNING ${PROFILE_COLUMNS}`,
  )
    .bind(photoId, at, id)
    .first<ProfileRow>();

/** Avatar photo ids for many people (hidden ones too). */
export const avatarRows = (env: Env, ids: string[]) =>
  env.PEOPLE_DB.prepare(
    `SELECT id, avatar_photo_id FROM profiles WHERE id IN (SELECT value FROM json_each(?))`,
  )
    .bind(JSON.stringify(ids))
    .all<{ id: string; avatar_photo_id: string | null }>()
    .then((r) => r.results);

// ---------------------------------------------------------------- search (ADR 0017)

export type SearchRow = Pick<
  ProfileRow,
  "id" | "username" | "display_name" | "bio" | "followers_count" | "created_at"
>;
const SEARCH_COLUMNS = "id, username, display_name, bio, followers_count, created_at";

export const searchRowById = (env: Env, id: string) =>
  env.PEOPLE_DB.prepare(`SELECT ${SEARCH_COLUMNS} FROM profiles WHERE id = ? AND hidden_at IS NULL`)
    .bind(id)
    .first<SearchRow>();

/** Shown profiles in (created_at, id) order after the "created_at|id" cursor. */
export const searchRowsAfter = (env: Env, after: string | null, limit: number) =>
  env.PEOPLE_DB.prepare(
    `SELECT ${SEARCH_COLUMNS} FROM profiles WHERE hidden_at IS NULL AND (?1 IS NULL OR created_at || '|' || id > ?1)
      ORDER BY created_at, id LIMIT ?2`,
  )
    .bind(after, limit)
    .all<SearchRow>()
    .then((r) => r.results);

// ---------------------------------------------------------------- private details (ADR 0039)

export type DetailsRow = {
  country: string | null;
  city: string | null;
  birth_year: number | null;
  gender: Gender | null;
  language: string | null;
  time_zone: string | null;
  suggestions: number;
  partners: number;
  prompt_dismissed: number;
};

export const detailsRow = (env: Env, me: string) =>
  env.PEOPLE_DB.prepare("SELECT * FROM private_details WHERE account_id = ?").bind(me).first<DetailsRow>();

/** Saves only the columns given (a whitelist the service builds), making the row if needed. */
export async function upsertDetails(
  env: Env,
  me: string,
  columns: [keyof DetailsRow, string | number | null][],
  at: string,
) {
  const names = [...columns.map(([name]) => name), "updated_at"];
  await env.PEOPLE_DB.prepare(
    `INSERT INTO private_details (account_id, ${names.join(", ")})
     VALUES (?, ${names.map(() => "?").join(", ")})
     ON CONFLICT (account_id) DO UPDATE SET ${names.map((n) => `${n} = excluded.${n}`).join(", ")}`,
  )
    .bind(me, ...columns.map(([, value]) => value), at)
    .run();
}

export const birthYearRow = (env: Env, accountId: string) =>
  env.PEOPLE_DB.prepare("SELECT birth_year FROM private_details WHERE account_id = ?")
    .bind(accountId)
    .first<{ birth_year: number | null }>()
    .then((row) => row?.birth_year ?? null);

// ---------------------------------------------------------------- car notes (ADR 0049)

export const upsertNote = (env: Env, me: string, text: string, createdAt: string, expiresAt: string) =>
  env.PEOPLE_DB.prepare(
    `INSERT INTO notes (account_id, text, created_at, expires_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (account_id) DO UPDATE SET text = excluded.text, created_at = excluded.created_at,
       expires_at = excluded.expires_at`,
  )
    .bind(me, text, createdAt, expiresAt)
    .run();

export const deleteNoteRow = (env: Env, me: string) =>
  env.PEOPLE_DB.prepare("DELETE FROM notes WHERE account_id = ?").bind(me).run();

/** Ids of the (up to 1000) people `me` follows. */
export const followeeIds = (env: Env, me: string) =>
  env.PEOPLE_DB.prepare("SELECT followee_id AS id FROM follows WHERE follower_id = ? LIMIT 1000")
    .bind(me)
    .all<{ id: string }>()
    .then((r) => r.results.map((row) => row.id));

/** Notes of these people not expired at `now`, shown profiles only, `me` first then newest. */
export const liveNoteRows = (env: Env, ids: string[], me: string, now: string, limit: number) =>
  env.PEOPLE_DB.prepare(
    `SELECT n.account_id, n.text, n.created_at, n.expires_at, p.display_name
       FROM notes n JOIN profiles p ON p.id = n.account_id
      WHERE n.account_id IN (SELECT value FROM json_each(?1)) AND n.expires_at > ?2
        AND p.hidden_at IS NULL
      ORDER BY (n.account_id = ?3) DESC, n.created_at DESC LIMIT ?4`,
  )
    .bind(JSON.stringify(ids), now, me, limit)
    .all<{ account_id: string; text: string; created_at: string; expires_at: string; display_name: string }>()
    .then((r) => r.results);

// ---------------------------------------------------------------- suggestions (ADR 0023)

/** People followed by the (up to 200 newest) people I follow, most shared first. */
export const friendsOfFriends = (env: Env, me: string) =>
  env.PEOPLE_DB.prepare(
    `SELECT f2.followee_id AS id, COUNT(*) AS n, MIN(f1.followee_id) AS via
       FROM (SELECT followee_id FROM follows WHERE follower_id = ?1 ORDER BY created_at DESC LIMIT 200) f1
       JOIN follows f2 ON f2.follower_id = f1.followee_id
      WHERE f2.followee_id != ?1
      GROUP BY f2.followee_id ORDER BY n DESC LIMIT 30`,
  )
    .bind(me)
    .all<{ id: string; n: number; via: string }>()
    .then((r) => r.results);

/** The 30 most followed shown people other than me. */
export const popularIds = (env: Env, me: string) =>
  env.PEOPLE_DB.prepare(
    "SELECT id FROM profiles WHERE id != ? AND hidden_at IS NULL ORDER BY followers_count DESC, created_at DESC LIMIT 30",
  )
    .bind(me)
    .all<{ id: string }>()
    .then((r) => r.results.map((row) => row.id));

/**
 * Of these ids: the ones I follow, blocked either way, or hid from suggestions. The ids go in
 * as one JSON value (D1 takes at most 100 values per query).
 */
export const notSuggestableIds = (env: Env, me: string, ids: string[]) =>
  env.PEOPLE_DB.prepare(
    `WITH picked(id) AS (SELECT value FROM json_each(?2))
     SELECT followee_id AS id FROM follows WHERE follower_id = ?1 AND followee_id IN picked
     UNION SELECT blocked_id FROM blocks WHERE blocker_id = ?1 AND blocked_id IN picked
     UNION SELECT blocker_id FROM blocks WHERE blocked_id = ?1 AND blocker_id IN picked
     UNION SELECT person_id FROM suggestion_hides WHERE account_id = ?1 AND person_id IN picked`,
  )
    .bind(me, JSON.stringify(ids))
    .all<{ id: string }>()
    .then((r) => r.results.map((row) => row.id));

export const insertSuggestionHide = (env: Env, me: string, personId: string, at: string) =>
  env.PEOPLE_DB.prepare(
    "INSERT INTO suggestion_hides (account_id, person_id, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING",
  )
    .bind(me, personId, at)
    .run();

// ---------------------------------------------------------------- download my data (ADR 0042)

type Row = Record<string, unknown>;
const rowsOf = (db: D1Database, sql: string, me: string) =>
  db
    .prepare(sql)
    .bind(me)
    .all<Row>()
    .then((r) => r.results);

/** What the people module keeps about someone, as stored ("download my data", ADR 0042, 0057). Unfiltered: the service drops secrets. */
export async function personalDataRows(env: Env, me: string) {
  const db = env.PEOPLE_DB;
  const [profile, aboutYou, following, followers, blocked] = await Promise.all([
    rowsOf(db, "SELECT * FROM profiles WHERE id = ?", me),
    rowsOf(db, "SELECT * FROM private_details WHERE account_id = ?", me),
    rowsOf(db, "SELECT followee_id, created_at FROM follows WHERE follower_id = ?", me),
    rowsOf(db, "SELECT follower_id, created_at FROM follows WHERE followee_id = ?", me),
    rowsOf(db, "SELECT blocked_id, created_at FROM blocks WHERE blocker_id = ?", me),
  ]);
  const publicLinks = await rowsOf(db, "SELECT * FROM public_links WHERE account_id = ?", me);
  return { profile, aboutYou, following, followers, blocked, publicLinks };
}

// ---------------------------------------------------------------- for other modules (ADR 0053)

/** Names of shown (not hidden) profiles by id. */
export const shownNameRows = (env: Env, ids: string[]) =>
  env.PEOPLE_DB.prepare(
    `SELECT id, display_name FROM profiles WHERE hidden_at IS NULL AND id IN (SELECT value FROM json_each(?))`,
  )
    .bind(JSON.stringify(ids))
    .all<{ id: string; display_name: string }>()
    .then((r) => r.results);

/** Whether `follower` follows `followee`. */
export const followExists = async (env: Env, follower: string, followee: string) =>
  (await env.PEOPLE_DB.prepare("SELECT 1 AS ok FROM follows WHERE follower_id = ? AND followee_id = ?")
    .bind(follower, followee)
    .first()) !== null;

// ---------------------------------------------------------------- account removal and reports (ADR 0056)

/** People `me` follows. */
export const followeeIdsOf = (env: Env, me: string) =>
  env.PEOPLE_DB.prepare("SELECT followee_id FROM follows WHERE follower_id = ?")
    .bind(me)
    .all<{ followee_id: string }>()
    .then((r) => r.results.map((row) => row.followee_id));

/**
 * Erases a person's rows in one batch: their followers' "following" counts go down by one, then
 * follows, blocks, private details, notes, suggestion hides and the profile are deleted.
 */
export async function erasePersonRows(env: Env, me: string): Promise<void> {
  const db = env.PEOPLE_DB;
  await db.batch([
    db
      .prepare(
        "UPDATE profiles SET following_count = MAX(0, following_count - 1) WHERE id IN (SELECT follower_id FROM follows WHERE followee_id = ?)",
      )
      .bind(me),
    db.prepare("DELETE FROM follows WHERE follower_id = ?1 OR followee_id = ?1").bind(me),
    db.prepare("DELETE FROM blocks WHERE blocker_id = ?1 OR blocked_id = ?1").bind(me),
    db.prepare("DELETE FROM private_details WHERE account_id = ?").bind(me),
    db.prepare("DELETE FROM notes WHERE account_id = ?").bind(me),
    db.prepare("DELETE FROM public_links WHERE account_id = ?").bind(me),
    db.prepare("DELETE FROM suggestion_hides WHERE account_id = ?1 OR person_id = ?1").bind(me),
    db.prepare("DELETE FROM profiles WHERE id = ?").bind(me),
  ]);
}

/** Hides (a time) or shows (null) a profile. */
export async function setProfileHiddenRow(env: Env, id: string, at: string | null): Promise<void> {
  await env.PEOPLE_DB.prepare("UPDATE profiles SET hidden_at = ? WHERE id = ?").bind(at, id).run();
}

/** A profile's name, username and bio (hidden ones too). */
export const profileForReport = (env: Env, id: string) =>
  env.PEOPLE_DB.prepare("SELECT display_name, username, bio FROM profiles WHERE id = ?")
    .bind(id)
    .first<{ display_name: string; username: string; bio: string | null }>();

/** Shown profiles by id, in no order, without anyone who has a block with `viewer`. */
export const profileRowsByIdsFor = (env: Env, ids: string[], viewer: string) =>
  env.PEOPLE_DB.prepare(
    `SELECT ${PROFILE_COLUMNS} FROM profiles
      WHERE hidden_at IS NULL AND id IN (SELECT value FROM json_each(?1)) AND ${noBlockWith("id", "?2")}`,
  )
    .bind(JSON.stringify(ids), viewer)
    .all<ProfileRow>()
    .then((r) => r.results);

// ---------------------------------------------------------------- public links (ADR 0073)

export interface PublicLinksRow {
  allowed: number;
  decided_at: string;
  version: number;
}

/** Someone's public links answer, or null when they were never asked. */
export const publicLinksRow = (env: Env, id: string) =>
  env.PEOPLE_DB.prepare("SELECT allowed, decided_at, version FROM public_links WHERE account_id = ?")
    .bind(id)
    .first<PublicLinksRow>();

/** Saves an answer with its time and the version of the text. */
export async function savePublicLinksRow(env: Env, id: string, row: PublicLinksRow): Promise<void> {
  await env.PEOPLE_DB.prepare(
    `INSERT INTO public_links (account_id, allowed, decided_at, version) VALUES (?, ?, ?, ?)
     ON CONFLICT (account_id) DO UPDATE SET allowed = excluded.allowed, decided_at = excluded.decided_at,
       version = excluded.version`,
  )
    .bind(id, row.allowed, row.decided_at, row.version)
    .run();
}

/**
 * A shown (not hidden) profile that allows public links, by id or by username, or null. Missing,
 * hidden and "off" all give null, so a visitor can't tell them apart.
 */
export const publicProfileRow = (env: Env, ref: string, minVersion: number) =>
  env.PEOPLE_DB.prepare(
    `SELECT p.id, p.username, p.display_name, p.avatar_photo_id FROM profiles p
     JOIN public_links l ON l.account_id = p.id AND l.allowed = 1 AND l.version >= ?3
     WHERE (p.id = ?1 OR p.username = ?2) AND p.hidden_at IS NULL LIMIT 1`,
  )
    .bind(ref, ref.toLowerCase(), minVersion)
    .first<{ id: string; username: string; display_name: string; avatar_photo_id: string | null }>();
