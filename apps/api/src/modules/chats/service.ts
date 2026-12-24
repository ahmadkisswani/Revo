import { birthYearOf, isMinor, requireBirthYear } from "../people/details";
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
type StoredMedia = {
  /** post / listing: a share; id is the post or listing id, nothing is stored in R2 (ADR 0040). */
  kind: "photo" | "voice" | "gif" | "post" | "listing";
  id: string;
  ms?: number;
  w?: number;
  h?: number;
  /** Voice: waveform bars, 0–31 (ADR 0037). */
  p?: number[];
};

const PAGE = 50;

/** The chat list line: the text, or a marker the app shows as an icon and a word. */
function previewOf(body: string, media: StoredMedia[]): string {
  if (body) return body.slice(0, 80);
  for (const kind of ["voice", "gif", "post", "listing"] as const)
    if (media.some((m) => m.kind === kind)) return `[${kind}]`;
  return "[photo]";
}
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
    `SELECT id, display_name FROM profiles WHERE hidden_at IS NULL AND id IN (${ids.map(() => "?").join(",")})`,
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
  const exists = await env.PEOPLE_DB.prepare(
    "SELECT 1 AS ok FROM profiles WHERE id = ? AND hidden_at IS NULL",
  )
    .bind(to)
    .first();
  if (!exists) throw ApiError.notFound("No such person");
  const [a, b] = pair(me, to);
  const followsMe = await env.PEOPLE_DB.prepare(
    "SELECT 1 AS ok FROM follows WHERE follower_id = ? AND followee_id = ?",
  )
    .bind(to, me)
    .first();
  const existing = await env.CHATS_DB.prepare("SELECT 1 AS ok FROM chats WHERE a_id = ? AND b_id = ?")
    .bind(a, b)
    .first();
  if (!existing && !followsMe) {
    // A new chat request (ADR 0039): the sender gives a birth year, and an adult can't start one
    // with someone under 18; if the young person follows them, that was their choice.
    const mine = await requireBirthYear(env, me);
    const theirs = await birthYearOf(env, to);
    if (!isMinor(mine) && theirs && isMinor(theirs)) throw ApiError.validation({ to: "chat.minor" });
  }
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

const toMessage = (chatId: string, row: MessageRow, me: string): ChatMessage => ({
  id: row.id,
  senderId: row.sender_id,
  mine: row.sender_id === me,
  body: row.body,
  media: (JSON.parse(row.media) as StoredMedia[]).map((m): ChatMedia =>
    // GIFs come from GIPHY by their checked id; photos and voice from our private storage.
    m.kind === "gif"
      ? { kind: "gif", url: gifUrl(m.id), width: m.w, height: m.h }
      : m.kind === "post"
        ? { kind: "post", id: m.id, url: `/posts/${m.id}` }
        : m.kind === "listing"
          ? { kind: "listing", id: m.id, url: `/market/${m.id}` }
          : {
              kind: m.kind,
              url: `/api/v1/chats/${chatId}/media/${m.id}`,
              ...(m.ms ? { ms: m.ms } : {}),
              ...(m.p ? { peaks: m.p } : {}),
            },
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
  const [[chat], reactions] = await Promise.all([
    summaries(env, me, [row]),
    reactionsFor(
      env,
      page.map((m) => m.id),
    ),
  ]);
  return {
    chat: chat!,
    items: page.reverse().map((m) => {
      const all = reactions.get(m.id) ?? [];
      return {
        ...toMessage(id, m, me),
        reactions: all,
        myReaction: all.find((r) => r.accountId === me)?.emoji ?? null,
      };
    }),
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
  const preview = previewOf(body.trim(), media);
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
    message: toMessage(
      id,
      {
        id: messageId,
        sender_id: me,
        body: body.trim(),
        media: JSON.stringify(media),
        created_at: now,
      },
      me,
    ),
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

/** Reactions for a page of messages, in one query. */
async function reactionsFor(
  env: Env,
  ids: string[],
): Promise<Map<string, { emoji: string; accountId: string }[]>> {
  const out = new Map<string, { emoji: string; accountId: string }[]>();
  if (ids.length === 0) return out;
  const { results } = await env.CHATS_DB.prepare(
    `SELECT message_id, account_id, emoji FROM chat_reactions WHERE message_id IN (SELECT value FROM json_each(?))`,
  )
    .bind(JSON.stringify(ids))
    .all<{ message_id: string; account_id: string; emoji: string }>();
  for (const r of results)
    out.set(r.message_id, [...(out.get(r.message_id) ?? []), { emoji: r.emoji, accountId: r.account_id }]);
  return out;
}

async function messageIn(env: Env, chatId: string, messageId: string): Promise<MessageRow> {
  const row = await env.CHATS_DB.prepare(
    "SELECT id, sender_id, body, media, created_at FROM chat_messages WHERE id = ? AND chat_id = ?",
  )
    .bind(messageId, chatId)
    .first<MessageRow>();
  if (!row) throw ApiError.notFound("No such message");
  return row;
}

/** React to a message (or take the reaction back with null). Returns who to tell. */
export async function setReaction(
  env: Env,
  me: string,
  chatId: string,
  messageId: string,
  emoji: string | null,
) {
  const row = await chatFor(env, me, chatId);
  await messageIn(env, chatId, messageId);
  if (emoji === null) {
    await env.CHATS_DB.prepare("DELETE FROM chat_reactions WHERE message_id = ? AND account_id = ?")
      .bind(messageId, me)
      .run();
  } else {
    if (await blockedBetween(env, me, other(row, me))) throw ApiError.blocked();
    await env.CHATS_DB.prepare(
      `INSERT INTO chat_reactions (message_id, account_id, emoji, created_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (message_id, account_id) DO UPDATE SET emoji = excluded.emoji, created_at = excluded.created_at`,
    )
      .bind(messageId, me, emoji, new Date().toISOString())
      .run();
  }
  return { to: other(row, me) };
}

/**
 * Unsend: your own message disappears for both people, with its reactions and its photos or
 * voice note (ADR 0037). The chat list then shows the message before it. Returns who to tell and
 * which files to delete.
 */
export async function unsendMessage(env: Env, me: string, chatId: string, messageId: string) {
  const row = await chatFor(env, me, chatId);
  const message = await messageIn(env, chatId, messageId);
  if (message.sender_id !== me) throw ApiError.forbidden("You can only unsend your own messages");
  const db = env.CHATS_DB;
  await db.batch([
    db.prepare("DELETE FROM chat_reactions WHERE message_id = ?").bind(messageId),
    db.prepare("DELETE FROM chat_messages WHERE id = ?").bind(messageId),
  ]);
  const before = await db
    .prepare(
      "SELECT sender_id, body, media, created_at FROM chat_messages WHERE chat_id = ? ORDER BY created_at DESC, id DESC LIMIT 1",
    )
    .bind(chatId)
    .first<{ sender_id: string; body: string; media: string; created_at: string }>();
  if (before) {
    const media = JSON.parse(before.media) as StoredMedia[];
    const preview = previewOf(before.body, media);
    await db
      .prepare("UPDATE chats SET last_at = ?, last_preview = ?, last_sender = ? WHERE id = ?")
      .bind(before.created_at, preview, before.sender_id, chatId)
      .run();
  } else {
    await db
      .prepare("UPDATE chats SET last_preview = '', last_sender = NULL WHERE id = ?")
      .bind(chatId)
      .run();
  }
  const files = (JSON.parse(message.media) as StoredMedia[])
    .filter((m) => m.kind === "photo" || m.kind === "voice")
    .map((m) => m.id);
  return { to: other(row, me), files };
}

/**
 * Share a post or listing (ADR 0040): to each person, in the chat with them (opened as a request if
 * they don't follow you, like any first message). Someone blocked, or a closed chat, is skipped
 * and reported back, never an error for the whole share.
 */
export async function shareTo(
  env: Env,
  me: string,
  kind: "post" | "listing",
  id: string,
  to: string[],
  note: string,
): Promise<{ sent: { to: string; chatId: string; requested: boolean }[]; failed: string[] }> {
  const sent: { to: string; chatId: string; requested: boolean }[] = [];
  const failed: string[] = [];
  for (const person of [...new Set(to)]) {
    try {
      const chat = await openChat(env, me, person);
      const result = await sendMessage(env, me, chat.id, note, [{ kind, id }]);
      sent.push({ to: person, chatId: chat.id, requested: result.requested });
    } catch {
      failed.push(person);
    }
  }
  return { sent, failed };
}
