/**
 * SQL for the chats module (ADR 0053). Only reads and writes rows: no rules here. The service
 * decides who may do what and what the rows mean.
 */
import type { Env } from "../../env";

export interface ChatRow {
  id: string;
  a_id: string;
  b_id: string;
  status: "open" | "request" | "declined";
  requested_by: string | null;
  last_at: string;
  last_preview: string;
  last_sender: string | null;
  a_read_at: string | null;
  b_read_at: string | null;
}

export interface MessageRow {
  id: string;
  sender_id: string;
  body: string;
  media: string;
  created_at: string;
}

/** The chat with this id if `me` is one of its two people, or null. */
export const chatRowFor = (env: Env, id: string, me: string) =>
  env.CHATS_DB.prepare("SELECT * FROM chats WHERE id = ? AND (a_id = ?2 OR b_id = ?2)")
    .bind(id, me)
    .first<ChatRow>();

/** The chat of this pair (a < b), or null. */
export const chatRowOfPair = (env: Env, a: string, b: string) =>
  env.CHATS_DB.prepare("SELECT * FROM chats WHERE a_id = ? AND b_id = ?").bind(a, b).first<ChatRow>();

/** Creates the chat of this pair unless it exists. */
export const insertChatIfMissing = (
  env: Env,
  chat: {
    id: string;
    a: string;
    b: string;
    status: "open" | "request";
    requestedBy: string | null;
    at: string;
  },
) =>
  env.CHATS_DB.prepare(
    `INSERT INTO chats (id, a_id, b_id, status, requested_by, created_at, last_at) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (a_id, b_id) DO NOTHING`,
  )
    .bind(chat.id, chat.a, chat.b, chat.status, chat.requestedBy, chat.at, chat.at)
    .run();

/**
 * Chats of `me`, newest first (at most 100): "requests" are requests someone else sent;
 * "inbox" is open chats and requests `me` sent.
 */
export async function chatRowsOf(env: Env, me: string, box: "inbox" | "requests"): Promise<ChatRow[]> {
  const where =
    box === "requests"
      ? "status = 'request' AND requested_by != ?1"
      : "(status = 'open' OR (status = 'request' AND requested_by = ?1))";
  const { results } = await env.CHATS_DB.prepare(
    `SELECT * FROM chats WHERE a_id = ?1 AND ${where}
     UNION ALL SELECT * FROM chats WHERE b_id = ?1 AND ${where}
     ORDER BY last_at DESC LIMIT 100`,
  )
    .bind(me)
    .all<ChatRow>();
  return results;
}

/** A page of a chat's messages, newest first, before a time if given. */
export async function messageRows(
  env: Env,
  chatId: string,
  before: string | undefined,
  limit: number,
): Promise<MessageRow[]> {
  const { results } = await env.CHATS_DB.prepare(
    `SELECT id, sender_id, body, media, created_at FROM chat_messages
      WHERE chat_id = ? ${before ? "AND created_at < ?" : ""} ORDER BY created_at DESC, id DESC LIMIT ?`,
  )
    .bind(chatId, ...(before ? [before] : []), limit)
    .all<MessageRow>();
  return results;
}

/** Sets when one side ("a" or "b") last read the chat. */
export const saveReadAt = (env: Env, chatId: string, side: "a" | "b", at: string) =>
  env.CHATS_DB.prepare(`UPDATE chats SET ${side === "a" ? "a_read_at" : "b_read_at"} = ? WHERE id = ?`)
    .bind(at, chatId)
    .run();

export const saveChatStatus = (env: Env, chatId: string, status: "open" | "declined") =>
  env.CHATS_DB.prepare("UPDATE chats SET status = ? WHERE id = ?").bind(status, chatId).run();

/**
 * Saves a message and moves the chat's last message, marks it read for the sender's side, and
 * opens the chat if `open`, in one batch.
 */
export async function insertMessage(
  env: Env,
  message: { id: string; chatId: string; senderId: string; body: string; media: string; at: string },
  chat: { preview: string; senderSide: "a" | "b"; open: boolean },
): Promise<void> {
  const db = env.CHATS_DB;
  const column = chat.senderSide === "a" ? "a_read_at" : "b_read_at";
  await db.batch([
    db
      .prepare(
        "INSERT INTO chat_messages (id, chat_id, sender_id, body, media, created_at) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .bind(message.id, message.chatId, message.senderId, message.body, message.media, message.at),
    db
      .prepare(
        `UPDATE chats SET last_at = ?, last_preview = ?, last_sender = ?, ${column} = ?${chat.open ? ", status = 'open'" : ""} WHERE id = ?`,
      )
      .bind(message.at, chat.preview, message.senderId, message.at, message.chatId),
  ]);
}

/** Whether some message of this chat carries this media id. */
export const mediaRowInChat = async (env: Env, chatId: string, mediaId: string) =>
  !!(await env.CHATS_DB.prepare(
    "SELECT 1 AS ok FROM chat_messages WHERE chat_id = ? AND media LIKE ? LIMIT 1",
  )
    .bind(chatId, `%"${mediaId}"%`)
    .first());

/** Reactions of these messages. */
export async function reactionRows(env: Env, messageIds: string[]) {
  const { results } = await env.CHATS_DB.prepare(
    `SELECT message_id, account_id, emoji FROM chat_reactions WHERE message_id IN (SELECT value FROM json_each(?))`,
  )
    .bind(JSON.stringify(messageIds))
    .all<{ message_id: string; account_id: string; emoji: string }>();
  return results;
}

/** A message of this chat, or null. */
export const messageRowIn = (env: Env, chatId: string, messageId: string) =>
  env.CHATS_DB.prepare(
    "SELECT id, sender_id, body, media, created_at FROM chat_messages WHERE id = ? AND chat_id = ?",
  )
    .bind(messageId, chatId)
    .first<MessageRow>();

export const deleteReaction = (env: Env, messageId: string, me: string) =>
  env.CHATS_DB.prepare("DELETE FROM chat_reactions WHERE message_id = ? AND account_id = ?")
    .bind(messageId, me)
    .run();

/** Sets (or changes) `me`'s reaction to a message. */
export const saveReaction = (env: Env, messageId: string, me: string, emoji: string, at: string) =>
  env.CHATS_DB.prepare(
    `INSERT INTO chat_reactions (message_id, account_id, emoji, created_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (message_id, account_id) DO UPDATE SET emoji = excluded.emoji, created_at = excluded.created_at`,
  )
    .bind(messageId, me, emoji, at)
    .run();

/** Deletes a message and its reactions in one batch. */
export async function deleteMessage(env: Env, messageId: string): Promise<void> {
  const db = env.CHATS_DB;
  await db.batch([
    db.prepare("DELETE FROM chat_reactions WHERE message_id = ?").bind(messageId),
    db.prepare("DELETE FROM chat_messages WHERE id = ?").bind(messageId),
  ]);
}

/** The newest message left in a chat, or null. */
export const lastMessageRow = (env: Env, chatId: string) =>
  env.CHATS_DB.prepare(
    "SELECT sender_id, body, media, created_at FROM chat_messages WHERE chat_id = ? ORDER BY created_at DESC, id DESC LIMIT 1",
  )
    .bind(chatId)
    .first<{ sender_id: string; body: string; media: string; created_at: string }>();

/** Sets the chat's last message line. */
export const saveLastMessage = (
  env: Env,
  chatId: string,
  last: { at: string; preview: string; senderId: string },
) =>
  env.CHATS_DB.prepare("UPDATE chats SET last_at = ?, last_preview = ?, last_sender = ? WHERE id = ?")
    .bind(last.at, last.preview, last.senderId, chatId)
    .run();

/** Empties the chat's last message line (no messages left). */
export const clearLastMessage = (env: Env, chatId: string) =>
  env.CHATS_DB.prepare("UPDATE chats SET last_preview = '', last_sender = NULL WHERE id = ?")
    .bind(chatId)
    .run();

// ---------------------------------------------------------------- for other modules (chats/public.ts)

/** The other person of each open chat of `me`, newest first (at most 200). */
export const openChatPartnerRows = (env: Env, me: string) =>
  env.CHATS_DB.prepare(
    `SELECT CASE WHEN a_id = ?1 THEN b_id ELSE a_id END AS id FROM chats
      WHERE (a_id = ?1 OR b_id = ?1) AND status = 'open' ORDER BY last_at DESC LIMIT 200`,
  )
    .bind(me)
    .all<{ id: string }>()
    .then((r) => r.results.map((row) => row.id));

// ---------------------------------------------------------------- reports (ADR 0056)

/** A message of a chat: its sender and text. */
export const messageForReport = (env: Env, id: string, chatId: string) =>
  env.CHATS_DB.prepare("SELECT sender_id, body, created_at FROM chat_messages WHERE id = ? AND chat_id = ?")
    .bind(id, chatId)
    .first<{ sender_id: string; body: string; created_at: string }>();

/** Replaces a message's text and drops its media from the thread. */
export async function replaceMessageRow(env: Env, id: string, body: string): Promise<void> {
  await env.CHATS_DB.prepare("UPDATE chat_messages SET body = ?, media = '[]' WHERE id = ?")
    .bind(body, id)
    .run();
}

// ---------------------------------------------------------------- data export (ADR 0057)

/** The messages someone sent, as stored ("download my data"). */
export const personalChatRows = (env: Env, me: string) =>
  env.CHATS_DB.prepare("SELECT chat_id, body, created_at FROM chat_messages WHERE sender_id = ?")
    .bind(me)
    .all<Record<string, unknown>>()
    .then((r) => r.results);
