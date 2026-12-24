import type { Note } from "@revo/contracts";
import type { Env } from "../../env";
import { avatarUrls, blockedSet } from "./service";

const DAY_MS = 86_400_000;
/** At most this many notes in the row: mine, then the newest. */
const MAX_NOTES = 50;

/** Sets (or replaces) my note for the next 24 hours. The text was checked by moderation first. */
export async function setNote(env: Env, me: string, text: string): Promise<Note> {
  const now = new Date();
  const expires = new Date(now.getTime() + DAY_MS);
  await env.PEOPLE_DB.prepare(
    `INSERT INTO notes (account_id, text, created_at, expires_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (account_id) DO UPDATE SET text = excluded.text, created_at = excluded.created_at,
       expires_at = excluded.expires_at`,
  )
    .bind(me, text, now.toISOString(), expires.toISOString())
    .run();
  const [note] = await notesOf(env, me, [me]);
  return note!;
}

export async function deleteNote(env: Env, me: string): Promise<void> {
  await env.PEOPLE_DB.prepare("DELETE FROM notes WHERE account_id = ?").bind(me).run();
}

/**
 * Notes I can see: mine, people I follow, and people I have an open chat with. Not expired,
 * nobody I blocked or who blocked me. Mine first, then newest.
 */
export async function listNotes(env: Env, me: string): Promise<Note[]> {
  const [following, chats] = await Promise.all([
    env.PEOPLE_DB.prepare("SELECT followee_id AS id FROM follows WHERE follower_id = ? LIMIT 1000")
      .bind(me)
      .all<{ id: string }>(),
    env.CHATS_DB.prepare(
      `SELECT CASE WHEN a_id = ?1 THEN b_id ELSE a_id END AS id FROM chats
        WHERE (a_id = ?1 OR b_id = ?1) AND status = 'open' ORDER BY last_at DESC LIMIT 200`,
    )
      .bind(me)
      .all<{ id: string }>(),
  ]);
  const ids = [me, ...following.results.map((r) => r.id), ...chats.results.map((r) => r.id)];
  return notesOf(env, me, [...new Set(ids)]);
}

async function notesOf(env: Env, me: string, ids: string[]): Promise<Note[]> {
  const [{ results }, blocked] = await Promise.all([
    env.PEOPLE_DB.prepare(
      `SELECT n.account_id, n.text, n.created_at, n.expires_at, p.display_name
         FROM notes n JOIN profiles p ON p.id = n.account_id
        WHERE n.account_id IN (SELECT value FROM json_each(?1)) AND n.expires_at > ?2
          AND p.hidden_at IS NULL
        ORDER BY (n.account_id = ?3) DESC, n.created_at DESC LIMIT ?4`,
    )
      .bind(JSON.stringify(ids), new Date().toISOString(), me, MAX_NOTES)
      .all<{
        account_id: string;
        text: string;
        created_at: string;
        expires_at: string;
        display_name: string;
      }>(),
    blockedSet(env, me),
  ]);
  const visible = results.filter((r) => !blocked.has(r.account_id));
  const avatars = await avatarUrls(
    env,
    visible.map((r) => r.account_id),
  );
  return visible.map((r) => ({
    author: { id: r.account_id, name: r.display_name, avatarUrl: avatars.get(r.account_id) ?? null },
    text: r.text,
    createdAt: r.created_at,
    expiresAt: r.expires_at,
    mine: r.account_id === me,
  }));
}
