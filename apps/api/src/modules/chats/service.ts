import { gifUrl } from "../../lib/gifs";
import type { ChatMedia, ChatMessage, ChatSummary, ChatThread } from "@revo/contracts";
import type { Env } from "../../env";
import { newId } from "../../lib/crypto";
import { ApiError } from "../../lib/errors";
import { avatarUrls, blockedBetween, blockedSet } from "../people/service";

interface ChatRow {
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
interface MessageRow {
  id: string;
  sender_id: string;
  body: string;
  media: string;
  created_at: string;
}
type StoredMedia = { kind: "photo" | "voice" | "gif"; id: string; ms?: number; w?: number; h?: number };

const PAGE = 50;
const pair = (x: string, y: string) => (x < y ? [x, y] : [y, x]);
const other = (row: ChatRow, me: string) => (row.a_id === me ? row.b_id : row.a_id);
const myRead = (row: ChatRow, me: string) => (row.a_id === me ? row.a_read_at : row.b_read_at);
const theirRead = (row: ChatRow, me: string) => (row.a_id === me ? row.b_read_at : row.a_read_at);

/** The chat if `me` is in it; anyone else gets "not found", so chats can't be discovered. */
export async function chatFor(env: Env, me: string, id: string): Promise<ChatRow> {
  const row = await env.CHATS_DB.prepare("SELECT * FROM chats WHERE id = ? AND (a_id = ?2 OR b_id = ?2)")
    .bind(id, me)
    .first<ChatRow>();
  if (!row) throw ApiError.notFound("No such chat");
  return row;
}

async function names(env: Env, ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const { results } = await env.PEOPLE_DB.prepare(
    `SELECT id, display_name FROM profiles WHERE id IN (${ids.map(() => "?").join(",")})`,
  )
    .bind(...ids)
    .all<{ id: string; display_name: string }>();
  return new Map(results.map((row) => [row.id, row.display_name]));
}

async function summaries(env: Env, me: string, rows: ChatRow[]): Promise<ChatSummary[]> {
  const others = [...new Set(rows.map((row) => other(row, me)))];
  const [nameOf, avatars] = await Promise.all([names(env, others), avatarUrls(env, others)]);
  return rows.map((row) => {
    const read = myRead(row, me);
    return {
      id: row.id,
      with: {
        id: other(row, me),
        name: nameOf.get(other(row, me)) ?? "",
        avatarUrl: avatars.get(other(row, me)) ?? null,
      },
      status: row.status,
      needsAnswer: row.status === "request" && row.requested_by !== me,
      lastAt: row.last_at,
      preview: row.last_preview,
      lastFromMe: row.last_sender === me,
      unread: !!row.last_sender && row.last_sender !== me && (!read || read < row.last_at),
    };
  });
}

/**
 * Opens the chat with someone (or the one that already exists). If they follow you it's open;
 * otherwise it's a request they can accept or decline (ADR 0029). Never with blocked people.
 */
export async function openChat(env: Env, me: string, to: string): Promise<ChatSummary> {
  if (to === me) throw ApiError.validation({ to: "chat.self" });
  if (await blockedBetween(env, me, to)) throw ApiError.blocked();
  const exists = await env.PEOPLE_DB.prepare("SELECT 1 AS ok FROM profiles WHERE id = ?").bind(to).first();
  if (!exists) throw ApiError.notFound("No such person");
  const [a, b] = pair(me, to);
  const followsMe = await env.PEOPLE_DB.prepare(
    "SELECT 1 AS ok FROM follows WHERE follower_id = ? AND followee_id = ?",
  )
    .bind(to, me)
    .first();
  const now = new Date().toISOString();
  await env.CHATS_DB.prepare(
    `INSERT INTO chats (id, a_id, b_id, status, requested_by, created_at, last_at) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (a_id, b_id) DO NOTHING`,
  )
    .bind(newId(), a, b, followsMe ? "open" : "request", followsMe ? null : me, now, now)
    .run();
  const row = await env.CHATS_DB.prepare("SELECT * FROM chats WHERE a_id = ? AND b_id = ?")
    .bind(a, b)
    .first<ChatRow>();
  return (await summaries(env, me, [row!]))[0]!;
}

/** Your chats ("inbox": open ones and requests you sent) or requests waiting for your answer. */
export async function listChats(env: Env, me: string, box: "inbox" | "requests"): Promise<ChatSummary[]> {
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
  const blocked = await blockedSet(env, me);
  return summaries(
    env,
    me,
    results.filter((row) => !blocked.has(other(row, me)) && row.last_sender),
  );
}

/** How many chats have something new for you (the Inbox badge), and how many requests wait. */
export async function unreadChats(env: Env, me: string): Promise<{ count: number; requests: number }> {
  const [inbox, requests] = await Promise.all([listChats(env, me, "inbox"), listChats(env, me, "requests")]);
  return { count: inbox.filter((chat) => chat.unread).length, requests: requests.length };
}

const toMessage = (chatId: string, row: MessageRow): ChatMessage => ({
  id: row.id,
  senderId: row.sender_id,
  body: row.body,
  media: (JSON.parse(row.media) as StoredMedia[]).map((m): ChatMedia =>
    // GIFs come from GIPHY by their checked id; photos and voice from our private storage.
    m.kind === "gif"
      ? { kind: "gif", url: gifUrl(m.id), width: m.w, height: m.h }
      : { kind: m.kind, url: `/api/v1/chats/${chatId}/media/${m.id}`, ...(m.ms ? { ms: m.ms } : {}) },
  ),
  createdAt: row.created_at,
});

/** A page of messages (newest page first, each page oldest first), and marks the chat read. */
export async function thread(env: Env, me: string, id: string, cursor?: string): Promise<ChatThread> {
  const row = await chatFor(env, me, id);
  const { results } = await env.CHATS_DB.prepare(
    `SELECT id, sender_id, body, media, created_at FROM chat_messages
      WHERE chat_id = ? ${cursor ? "AND created_at < ?" : ""} ORDER BY created_at DESC, id DESC LIMIT ?`,
  )
    .bind(id, ...(cursor ? [cursor] : []), PAGE + 1)
    .all<MessageRow>();
  const page = results.slice(0, PAGE);
  const [chat] = await summaries(env, me, [row]);
  return {
    chat: chat!,
    items: page.reverse().map((m) => toMessage(id, m)),
    nextCursor: results.length > PAGE ? page[0]!.created_at : null,
    otherReadAt: theirRead(row, me),
  };
}

export async function markRead(env: Env, me: string, id: string): Promise<void> {
  const row = await chatFor(env, me, id);
  const column = row.a_id === me ? "a_read_at" : "b_read_at";
  await env.CHATS_DB.prepare(`UPDATE chats SET ${column} = ? WHERE id = ?`)
    .bind(new Date().toISOString(), id)
    .run();
}

/** Accept or decline a request sent to you. */
export async function answerRequest(env: Env, me: string, id: string, accept: boolean): Promise<void> {
  const row = await chatFor(env, me, id);
  if (row.status !== "request" || row.requested_by === me) throw ApiError.conflict("Nothing to answer");
  await env.CHATS_DB.prepare("UPDATE chats SET status = ? WHERE id = ?")
    .bind(accept ? "open" : "declined", id)
    .run();
}

/**
 * Saves a message. Replying to a request accepts it. A declined chat takes no more messages,
 * and blocked people can't write to each other. Returns the message and who to tell.
 */
export async function sendMessage(
  env: Env,
  me: string,
  id: string,
  body: string,
  media: StoredMedia[],
): Promise<{ message: ChatMessage; to: string; requested: boolean }> {
  const row = await chatFor(env, me, id);
  const to = other(row, me);
  if (row.status === "declined") throw ApiError.forbidden("This chat is closed");
  if (await blockedBetween(env, me, to)) throw ApiError.blocked();
  const now = new Date().toISOString();
  const messageId = newId();
  // A photo or voice note without text: a marker the app shows as an icon and a word.
  const preview =
    body.trim().slice(0, 80) ||
    (media.some((m) => m.kind === "voice")
      ? "[voice]"
      : media.some((m) => m.kind === "gif")
        ? "[gif]"
        : "[photo]");
  const accepts = row.status === "request" && row.requested_by !== me;
  const column = row.a_id === me ? "a_read_at" : "b_read_at";
  await env.CHATS_DB.batch([
    env.CHATS_DB.prepare(
      "INSERT INTO chat_messages (id, chat_id, sender_id, body, media, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    ).bind(messageId, id, me, body.trim(), JSON.stringify(media), now),
    env.CHATS_DB.prepare(
      `UPDATE chats SET last_at = ?, last_preview = ?, last_sender = ?, ${column} = ?${accepts ? ", status = 'open'" : ""} WHERE id = ?`,
    ).bind(now, preview, me, now, id),
  ]);
  return {
    message: toMessage(id, {
      id: messageId,
      sender_id: me,
      body: body.trim(),
      media: JSON.stringify(media),
      created_at: now,
    }),
    to,
    /** Still a request: the other person hasn't answered yet. */
    requested: row.status === "request" && !accepts,
  };
}

/** Whether this media belongs to a message in this chat (so links can't be swapped between chats). */
export async function mediaInChat(env: Env, chatId: string, mediaId: string): Promise<boolean> {
  const row = await env.CHATS_DB.prepare(
    "SELECT 1 AS ok FROM chat_messages WHERE chat_id = ? AND media LIKE ? LIMIT 1",
  )
    .bind(chatId, `%"${mediaId}"%`)
    .first();
  return !!row;
}
