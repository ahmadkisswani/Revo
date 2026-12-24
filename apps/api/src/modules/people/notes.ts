import type { Note } from "@revo/contracts";
import type { Env } from "../../env";
import { avatarUrls, blockedSet } from "./service";
import { openChatPartnerIds } from "../chats/public";
import { deleteNoteRow, followeeIds, liveNoteRows, upsertNote } from "./repository";

const DAY_MS = 86_400_000;
/** At most this many notes in the row: mine, then the newest. */
const MAX_NOTES = 50;

/** Sets (or replaces) my note for the next 24 hours. The text was checked by moderation first. */
export async function setNote(env: Env, me: string, text: string): Promise<Note> {
  const now = new Date();
  const expires = new Date(now.getTime() + DAY_MS);
  await upsertNote(env, me, text, now.toISOString(), expires.toISOString());
  const [note] = await notesOf(env, me, [me]);
  return note!;
}

export async function deleteNote(env: Env, me: string): Promise<void> {
  await deleteNoteRow(env, me);
}

/**
 * Notes I can see: mine, people I follow, and people I have an open chat with. Not expired,
 * nobody I blocked or who blocked me. Mine first, then newest.
 */
export async function listNotes(env: Env, me: string): Promise<Note[]> {
  const [following, chats] = await Promise.all([followeeIds(env, me), openChatPartnerIds(env, me)]);
  const ids = [me, ...following, ...chats];
  return notesOf(env, me, [...new Set(ids)]);
}

async function notesOf(env: Env, me: string, ids: string[]): Promise<Note[]> {
  const [results, blocked] = await Promise.all([
    liveNoteRows(env, ids, me, new Date().toISOString(), MAX_NOTES),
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
