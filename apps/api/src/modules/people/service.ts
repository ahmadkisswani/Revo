import type { Profile, UpdateProfileInput } from "@revo/contracts";
import type { Env } from "../../env";
import type { UserRegistered } from "../../events";
import { ApiError } from "../../lib/errors";
import { nowIso } from "../../lib/time";

interface ProfileRow {
  id: string;
  username: string;
  display_name: string;
  bio: string | null;
  created_at: string;
}

const toProfile = (row: ProfileRow): Profile => ({
  id: row.id,
  username: row.username,
  displayName: row.display_name,
  bio: row.bio,
  joinedAt: row.created_at,
});

export async function findByUsername(env: Env, username: string): Promise<Profile> {
  const row = await env.PEOPLE_DB.prepare(
    "SELECT id, username, display_name, bio, created_at FROM profiles WHERE username = ?",
  )
    .bind(username.toLowerCase())
    .first<ProfileRow>();
  if (!row) throw ApiError.notFound("No one with that username");
  return toProfile(row);
}

export async function findById(env: Env, id: string): Promise<Profile | null> {
  const row = await env.PEOPLE_DB.prepare(
    "SELECT id, username, display_name, bio, created_at FROM profiles WHERE id = ?",
  )
    .bind(id)
    .first<ProfileRow>();
  return row ? toProfile(row) : null;
}

export async function updateProfile(env: Env, id: string, input: UpdateProfileInput): Promise<Profile> {
  const row = await env.PEOPLE_DB.prepare(
    `UPDATE profiles
        SET display_name = COALESCE(?, display_name),
            bio = COALESCE(?, bio),
            updated_at = ?
      WHERE id = ?
      RETURNING id, username, display_name, bio, created_at`,
  )
    .bind(input.displayName ?? null, input.bio ?? null, nowIso(), id)
    .first<ProfileRow>();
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
