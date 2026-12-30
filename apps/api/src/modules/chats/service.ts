import { birthYearOf, isMinor, requireBirthYear } from "../people/details";
import { gifUrl } from "../../lib/gifs";
import type { ChatMedia, ChatMessage, ChatSummary, ChatThread } from "@revo/contracts";
import type { Env } from "../../env";
import { newId } from "../../lib/crypto";
import { ApiError } from "../../lib/errors";
import { stripPhotoMetadata } from "../../lib/photo-metadata";
import {
  avatarUrls,
  blockedBetween,
  blockedSet,
  isFollowing,
  personShown,
  shownDisplayNames,
} from "../people/service";
import {
  chatRowFor,
  chatRowOfPair,
  chatRowsOf,
  clearLastMessage,
  deleteMessage,
  deleteReaction,
  insertChatIfMissing,
  insertMessage,
  lastMessageRow,
  mediaRowInChat,
  messageRowIn,
  messageRows,
  reactionRows,
  saveChatStatus,
  saveLastMessage,
  saveReaction,
  saveReadAt,
  type ChatRow,
  type MessageRow,
} from "./repository";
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
const pair = (x: string, y: string): [string, string] => (x < y ? [x, y] : [y, x]);
const other = (row: ChatRow, me: string) => (row.a_id === me ? row.b_id : row.a_id);
const myRead = (row: ChatRow, me: string) => (row.a_id === me ? row.a_read_at : row.b_read_at);
const theirRead = (row: ChatRow, me: string) => (row.a_id === me ? row.b_read_at : row.a_read_at);

/** The chat if `me` is in it; anyone else gets "not found", so chats can't be discovered. */
export async function chatFor(env: Env, me: string, id: string): Promise<ChatRow> {
  const row = await chatRowFor(env, id, me);
  if (!row) throw ApiError.notFound("No such chat");
  return row;
}

/** Names of shown profiles (a hidden person shows without a name). */
const names = (env: Env, ids: string[]) => shownDisplayNames(env, ids);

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
  if (!(await personShown(env, to))) throw ApiError.notFound("No such person");
  const [a, b] = pair(me, to);
  const followsMe = await isFollowing(env, to, me);
  const existing = await chatRowOfPair(env, a, b);
  if (!existing && !followsMe) {
    // A new chat request (ADR 0039): the sender gives a birth year, and an adult can't start one
    // with someone under 18; if the young person follows them, that was their choice.
    const mine = await requireBirthYear(env, me);
    const theirs = await birthYearOf(env, to);
    if (!isMinor(mine) && theirs && isMinor(theirs)) throw ApiError.validation({ to: "chat.minor" });
  }
  const now = new Date().toISOString();
  await insertChatIfMissing(env, {
    id: newId(),
    a: a,
    b: b,
    status: followsMe ? "open" : "request",
    requestedBy: followsMe ? null : me,
    at: now,
  });
  const row = await chatRowOfPair(env, a, b);
  return (await summaries(env, me, [row!]))[0]!;
}

/** Your chats ("inbox": open ones and requests you sent) or requests waiting for your answer. */
export async function listChats(env: Env, me: string, box: "inbox" | "requests"): Promise<ChatSummary[]> {
  const results = await chatRowsOf(env, me, box);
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
  const results = await messageRows(env, id, cursor, PAGE + 1);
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
  await saveReadAt(env, id, row.a_id === me ? "a" : "b", new Date().toISOString());
}

/** Accept or decline a request sent to you. */
export async function answerRequest(env: Env, me: string, id: string, accept: boolean): Promise<void> {
  const row = await chatFor(env, me, id);
  if (row.status !== "request" || row.requested_by === me) throw ApiError.conflict("Nothing to answer");
  await saveChatStatus(env, id, accept ? "open" : "declined");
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
  await insertMessage(
    env,
    { id: messageId, chatId: id, senderId: me, body: body.trim(), media: JSON.stringify(media), at: now },
    { preview, senderSide: row.a_id === me ? "a" : "b", open: accepts },
  );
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
  return mediaRowInChat(env, chatId, mediaId);
}

/** Reactions for a page of messages, in one query. */
async function reactionsFor(
  env: Env,
  ids: string[],
): Promise<Map<string, { emoji: string; accountId: string }[]>> {
  const out = new Map<string, { emoji: string; accountId: string }[]>();
  if (ids.length === 0) return out;
  for (const r of await reactionRows(env, ids))
    out.set(r.message_id, [...(out.get(r.message_id) ?? []), { emoji: r.emoji, accountId: r.account_id }]);
  return out;
}

async function messageIn(env: Env, chatId: string, messageId: string): Promise<MessageRow> {
  const row = await messageRowIn(env, chatId, messageId);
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
    await deleteReaction(env, messageId, me);
  } else {
    if (await blockedBetween(env, me, other(row, me))) throw ApiError.blocked();
    await saveReaction(env, messageId, me, emoji, new Date().toISOString());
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
  await deleteMessage(env, messageId);
  const before = await lastMessageRow(env, chatId);
  if (before) {
    const media = JSON.parse(before.media) as StoredMedia[];
    const preview = previewOf(before.body, media);
    await saveLastMessage(env, chatId, { at: before.created_at, preview, senderId: before.sender_id });
  } else {
    await clearLastMessage(env, chatId);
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

/**
 * A chat photo as it is kept: made at most 1600 px wide as WebP when Cloudflare Images is there
 * (a new picture, no hidden data). Without it (local development) the original, with its EXIF,
 * XMP and comments removed, so a GPS place never reaches the other person (ADR 0076).
 */
export async function cleanChatPhoto(
  env: Env,
  bytes: ArrayBuffer,
  type: string,
): Promise<{ bytes: ArrayBuffer; type: string }> {
  if (!env.IMAGES) return { bytes: stripPhotoMetadata(bytes, type), type };
  const result = await env.IMAGES.input(new Blob([bytes]).stream())
    .transform({ width: 1600, fit: "scale-down" })
    .output({ format: "image/webp", quality: 82 });
  return {
    bytes: stripPhotoMetadata(await result.response().arrayBuffer(), "image/webp"),
    type: "image/webp",
  };
}
