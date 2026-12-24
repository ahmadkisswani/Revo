import { checkGif } from "../../lib/gifs";
import { displayName } from "../push/routes";
import {
  CHAT_REACTIONS,
  MAX_VOICE_PEAKS,
  MAX_CHAT_PHOTOS,
  MAX_CHAT_TEXT,
  MAX_PHOTO_BYTES,
  MAX_VOICE_BYTES,
  MAX_VOICE_MS,
  shareInput,
} from "@revo/contracts";
import { Hono } from "hono";
import type { AppEnv, Env } from "../../env";
import { newId } from "../../lib/crypto";
import { ApiError } from "../../lib/errors";
import { screen, screenPhotos, screenVoice } from "../../lib/moderation";
import { checkPhoto } from "../../lib/photos";
import { rateLimit } from "../../middleware/rate-limit";
import { callerOf, requireCaller } from "../../middleware/session";
import { signal } from "../live/hub";
import {
  answerRequest,
  chatFor,
  listChats,
  markRead,
  mediaInChat,
  openChat,
  sendMessage,
  setReaction,
  thread,
  unreadChats,
  unsendMessage,
} from "./service";
import { share, shareTargets } from "../share/service";
import { relayOutbox } from "../../lib/outbox";
import { parseBody } from "../../lib/validation";

const ID = /^[0-9a-f-]{36}$/;
const mediaKey = (chatId: string, mediaId: string) => `chat/${chatId}/${mediaId}`;

/** The audio type from the file's own first bytes (never the name or the type a client claims). */
export function detectVoiceType(bytes: ArrayBuffer): string | null {
  const b = new Uint8Array(bytes.slice(0, 12));
  const text = (from: number, to: number) => String.fromCharCode(...b.slice(from, to));
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return "audio/webm";
  if (text(0, 4) === "OggS") return "audio/ogg";
  if (text(4, 8) === "ftyp") return "audio/mp4";
  if (text(0, 3) === "ID3" || (b[0] === 0xff && (b[1]! & 0xe0) === 0xe0)) return "audio/mpeg";
  return null;
}

/** Photos are made again as WebP before saving: no GPS or other hidden data is kept. */
async function cleanPhoto(
  env: Env,
  bytes: ArrayBuffer,
  type: string,
): Promise<{ bytes: ArrayBuffer; type: string }> {
  if (!env.IMAGES) return { bytes, type };
  const result = await env.IMAGES.input(new Blob([bytes]).stream())
    .transform({ width: 1600, fit: "scale-down" })
    .output({ format: "image/webp", quality: 82 });
  return { bytes: await result.response().arrayBuffer(), type: "image/webp" };
}

/** /api/v1/chats — private messages with text, photos and voice notes (ADR 0029). */
export const chatRoutes = new Hono<AppEnv>()
  .use(requireCaller)
  // Share a post or Market listing with up to 10 people and into up to 5 groups (ADR 0040, 0051).
  .post("/share", rateLimit("WRITE_LIMITER", "chat-share"), async (c) => {
    const caller = callerOf(c);
    const input = await parseBody(c.req.raw, shareInput);
    const note = input.note ?? "";
    if (note) await screen(c, "message", note);
    const { result, chats, events } = await share(c.env, caller, input, note);
    c.executionCtx.waitUntil(
      Promise.all([
        events.length ? relayOutbox(c.env, "POSTS_DB", events).catch(() => undefined) : undefined,
        displayName(c.env, caller.accountId).then((actor) =>
          Promise.all(
            chats.flatMap(({ to, chatId, requested }) => [
              signal(c.env, to, { type: "chat", chatId }),
              c.env.ALERTS.notify([to], {
                kind: requested ? "request" : "message",
                actor,
                url: `/chats/${chatId}`,
              }),
            ]),
          ),
        ),
      ]),
    );
    return c.json(result);
  })
  // Who the share sheet offers: people (same car first) and groups you may post in (ADR 0051).
  .get("/share/targets", async (c) => {
    const kind = c.req.query("kind");
    return c.json(
      await shareTargets(c.env, callerOf(c).accountId, {
        q: c.req.query("q"),
        kind: kind === "post" || kind === "listing" ? kind : undefined,
        id: c.req.query("id")?.slice(0, 64),
      }),
    );
  })
  .get("/", async (c) =>
    c.json({
      chats: await listChats(
        c.env,
        callerOf(c).accountId,
        c.req.query("box") === "requests" ? "requests" : "inbox",
      ),
    }),
  )
  .get("/unread", async (c) => c.json(await unreadChats(c.env, callerOf(c).accountId)))
  .post("/", rateLimit("WRITE_LIMITER", "chat"), async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { to?: unknown };
    if (typeof body.to !== "string" || !ID.test(body.to)) throw ApiError.validation({ to: "chat.to" });
    return c.json(await openChat(c.env, callerOf(c).accountId, body.to), 201);
  })
  .get("/:id", async (c) =>
    c.json(await thread(c.env, callerOf(c).accountId, c.req.param("id"), c.req.query("cursor") || undefined)),
  )
  .post("/:id/read", async (c) => {
    await markRead(c.env, callerOf(c).accountId, c.req.param("id"));
    return c.body(null, 204);
  })
  .post("/:id/accept", async (c) => {
    await answerRequest(c.env, callerOf(c).accountId, c.req.param("id"), true);
    return c.body(null, 204);
  })
  .post("/:id/decline", async (c) => {
    await answerRequest(c.env, callerOf(c).accountId, c.req.param("id"), false);
    return c.body(null, 204);
  })
  .post("/:id/messages", rateLimit("WRITE_LIMITER", "chat-message"), async (c) => {
    const me = callerOf(c).accountId;
    const chatId = c.req.param("id");
    await chatFor(c.env, me, chatId);
    const declared = Number(c.req.header("content-length") ?? 0);
    if (declared > MAX_CHAT_PHOTOS * MAX_PHOTO_BYTES + MAX_VOICE_BYTES + 64_000) {
      throw ApiError.validation({ message: "chat.tooBig" });
    }
    const form = await c.req.formData();
    const text = String(form.get("body") ?? "");
    if (text.length > MAX_CHAT_TEXT) throw ApiError.validation({ body: "chat.tooLong" });
    const photoFiles = form.getAll("photos").filter((v): v is File => v instanceof File);
    if (photoFiles.length > MAX_CHAT_PHOTOS) throw ApiError.validation({ photos: "chat.tooManyPhotos" });
    const voiceFile = form.get("voice");
    const voiceMs = Number(form.get("voiceMs") ?? 0);
    const peaks = readPeaks(form.get("peaks"));
    const gifId = String(form.get("gif") ?? "");
    if (!text.trim() && photoFiles.length === 0 && !(voiceFile instanceof File) && !gifId) {
      throw ApiError.validation({ body: "chat.empty" });
    }

    const photos = await Promise.all(
      photoFiles.map(async (file) => checkPhoto(await file.arrayBuffer(), "photos")),
    );
    let voice: { bytes: ArrayBuffer; type: string } | null = null;
    if (voiceFile instanceof File) {
      const bytes = await voiceFile.arrayBuffer();
      if (bytes.byteLength > MAX_VOICE_BYTES) throw ApiError.validation({ voice: "chat.voiceTooBig" });
      if (!Number.isFinite(voiceMs) || voiceMs <= 0 || voiceMs > MAX_VOICE_MS)
        throw ApiError.validation({ voice: "chat.voiceTooLong" });
      const type = detectVoiceType(bytes);
      if (!type) throw ApiError.validation({ voice: "chat.voiceType" });
      voice = { bytes, type };
    }
    // The same rules as posts: bad words, racism and adult photos are stopped (ADR 0016).
    await screen(c, "message", text);
    if (photos.length) await screenPhotos(c, "message", photos);
    if (voice) await screenVoice(c, "message", voice.bytes);

    const stored: { kind: "photo" | "voice" | "gif"; id: string; ms?: number; w?: number; h?: number }[] = [];
    if (gifId) {
      // Checked with GIPHY (id and rating) before it is kept (ADR 0034).
      const gif = await checkGif(c.env, gifId);
      if (!gif) throw ApiError.validation({ gif: "gif.unavailable" });
      stored.push({ kind: "gif", id: gif.id, w: gif.w, h: gif.h });
    }
    for (const photo of photos) {
      const id = newId();
      const clean = await cleanPhoto(c.env, photo.bytes, photo.type);
      await c.env.PHOTOS_R2.put(mediaKey(chatId, id), clean.bytes, {
        httpMetadata: { contentType: clean.type },
      });
      stored.push({ kind: "photo", id });
    }
    if (voice) {
      const id = newId();
      await c.env.PHOTOS_R2.put(mediaKey(chatId, id), voice.bytes, {
        httpMetadata: { contentType: voice.type },
      });
      stored.push({ kind: "voice", id, ms: Math.round(voiceMs), ...(peaks ? { p: peaks } : {}) });
    }
    const { message, to, requested } = await sendMessage(c.env, me, chatId, text, stored);
    c.executionCtx.waitUntil(
      Promise.all([
        signal(c.env, to, { type: "chat", chatId }),
        // Only the sender's name goes into the notification, never the message (ADR 0032).
        displayName(c.env, me).then((actor) =>
          c.env.ALERTS.notify([to], {
            kind: requested ? "request" : "message",
            actor,
            url: `/chats/${chatId}`,
          }),
        ),
      ]),
    );
    return c.json(message, 201);
  })
  // Photos and voice notes: only the two people in the chat can load them, never cached by others.
  // React to a message, or take it back with { emoji: null } (ADR 0037).
  .put("/:id/messages/:messageId/reaction", rateLimit("WRITE_LIMITER", "chat-react"), async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { emoji?: unknown };
    const emoji = body.emoji === null ? null : CHAT_REACTIONS.find((e) => e === body.emoji);
    if (emoji === undefined) throw ApiError.validation({ emoji: "chat.reaction" });
    const chatId = c.req.param("id");
    const { to } = await setReaction(c.env, callerOf(c).accountId, chatId, c.req.param("messageId"), emoji);
    c.executionCtx.waitUntil(signal(c.env, to, { type: "chat", chatId }));
    return c.body(null, 204);
  })
  // Unsend your own message: gone for both, with its files (ADR 0037).
  .delete("/:id/messages/:messageId", rateLimit("WRITE_LIMITER", "chat-unsend"), async (c) => {
    const chatId = c.req.param("id");
    const { to, files } = await unsendMessage(c.env, callerOf(c).accountId, chatId, c.req.param("messageId"));
    c.executionCtx.waitUntil(
      Promise.all([
        signal(c.env, to, { type: "chat", chatId }),
        ...files.map((f) => c.env.PHOTOS_R2.delete(mediaKey(chatId, f))),
      ]),
    );
    return c.body(null, 204);
  })
  .get("/:id/media/:mediaId", async (c) => {
    const chatId = c.req.param("id");
    const mediaId = c.req.param("mediaId");
    if (!ID.test(mediaId)) throw ApiError.notFound();
    await chatFor(c.env, callerOf(c).accountId, chatId);
    if (!(await mediaInChat(c.env, chatId, mediaId))) throw ApiError.notFound();
    const object = await c.env.PHOTOS_R2.get(mediaKey(chatId, mediaId));
    if (!object) throw ApiError.notFound();
    return new Response(object.body, {
      headers: {
        "Content-Type": object.httpMetadata?.contentType ?? "application/octet-stream",
        "Cache-Control": "private, max-age=86400",
        "Content-Security-Policy": "default-src 'none'; sandbox",
        "X-Content-Type-Options": "nosniff",
      },
    });
  });

/** Waveform bars sent with a voice note: at most MAX_VOICE_PEAKS whole numbers, 0–31. */
function readPeaks(value: unknown): number[] | null {
  if (typeof value !== "string" || value.length > 400) return null;
  try {
    const list = JSON.parse(value) as unknown;
    if (!Array.isArray(list) || list.length === 0 || list.length > MAX_VOICE_PEAKS) return null;
    return list.every((n) => Number.isInteger(n) && n >= 0 && n <= 31) ? (list as number[]) : null;
  } catch {
    return null;
  }
}
