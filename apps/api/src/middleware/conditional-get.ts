import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "../env";

/**
 * Answers that hold private or one-time things are never kept by the browser: sign-in and
 * session, admin, push, chats (private messages), reports and appeals, birth year.
 */
const NEVER_STORED =
  /^\/api\/v1\/(auth|admin|push|live|chats|reports|appeals|people\/(me\/)?details|market\/conversations)(\/|$)/;

/** Bodies larger than this are sent in full every time (hashing them would cost more than it saves). */
const MAX_HASHED = 512 * 1024;

async function tagOf(body: ArrayBuffer): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", body));
  let text = "";
  for (const byte of digest.slice(0, 12)) text += String.fromCharCode(byte);
  return `"${btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}"`;
}

const matches = (header: string | undefined, tag: string) =>
  !!header && header.split(",").some((value) => value.trim().replace(/^W\//, "") === tag);

/**
 * Cheap refreshes (ADR 0069). A JSON answer gets an ETag (a hash of its bytes) and
 * `Cache-Control: private, no-cache`: the browser may keep it, but must ask every time. When the
 * app asks again with `If-None-Match` and nothing changed, the answer is an empty 304 and the
 * browser uses its copy: less data on a phone network, no JSON to read again.
 *
 * The server still does its normal work; only the transfer is saved. Never on shared caches
 * (`private`), and `Vary: Cookie, Authorization` so one account's copy is never used for another.
 * Routes that set their own Cache-Control keep it.
 */
export const conditionalGet: MiddlewareHandler<AppEnv> = async (c, next) => {
  await next();
  if (c.req.method !== "GET" || c.res.status !== 200) return;
  if (c.res.headers.has("Cache-Control") || c.res.headers.has("ETag")) return;
  if (!(c.res.headers.get("Content-Type") ?? "").startsWith("application/json")) return;
  if (NEVER_STORED.test(c.req.path)) return;
  const body = await c.res.clone().arrayBuffer();
  if (body.byteLength > MAX_HASHED) return;
  const tag = await tagOf(body);
  const headers = {
    ETag: tag,
    "Cache-Control": "private, no-cache",
    Vary: "Cookie, Authorization",
  };
  if (matches(c.req.header("If-None-Match"), tag)) {
    const notModified = new Headers(c.res.headers);
    notModified.delete("Content-Type");
    notModified.delete("Content-Length");
    for (const [name, value] of Object.entries(headers)) notModified.set(name, value);
    c.res = new Response(null, { status: 304, headers: notModified });
    return;
  }
  for (const [name, value] of Object.entries(headers)) c.header(name, value);
};
