import { recordActive } from "../lib/analytics";
import type { MiddlewareHandler } from "hono";
import type { AppEnv, Caller } from "../env";
import { SESSION_COOKIE, readCookie, serializeSessionCookie } from "../lib/cookies";
import { sha256Hex } from "../lib/crypto";
import { ApiError } from "../lib/errors";
import { DAY_MS, nowIso } from "../lib/time";

export const SESSION_TTL_MS = 30 * DAY_MS;
/** However often it is used, a session ends this long after sign-in; then you sign in again. */
export const SESSION_MAX_MS = 90 * DAY_MS;

/** The new end of a session used now: 30 days ahead, but never past 90 days from sign-in. */
export function slidExpiry(createdAt: number, now: number): number {
  return Math.min(now + SESSION_TTL_MS, createdAt + SESSION_MAX_MS);
}

interface SessionRow {
  session_id: string;
  created_at: string;
  last_seen_at: string;
  expires_at: string;
  account_id: string;
  username: string;
  display_name: string;
  email: string;
  email_verified: number;
}

export function isSecure(url: string): boolean {
  return new URL(url).protocol === "https:";
}

/**
 * Resolves the caller from the session cookie. Sessions slide: a session used at least
 * once a day stays alive, so people are not signed out while they keep using the app, up to
 * 90 days after sign-in, so a stolen cookie can't be used forever.
 */
export const loadCaller: MiddlewareHandler<AppEnv> = async (c, next) => {
  // A phone app's bearer token wins; then the cookie is not looked at, so a request is never
  // both (and the CSRF check, which is for cookies, can rely on that).
  const bearer = /^Bearer ([A-Za-z0-9_-]{20,200})$/.exec(c.req.header("authorization") ?? "")?.[1];
  const via = bearer ? "token" : "cookie";
  const token =
    bearer ??
    (c.req.header("authorization") ? undefined : readCookie(c.req.header("cookie"), SESSION_COOKIE));
  if (token) {
    const row = await c.env.AUTH_DB.prepare(
      `SELECT s.id AS session_id, s.created_at, s.last_seen_at, s.expires_at,
              a.id AS account_id, a.username, a.display_name, a.email, a.email_verified
         FROM sessions s JOIN accounts a ON a.id = s.account_id
        WHERE s.token_hash = ? AND s.revoked_at IS NULL`,
    )
      .bind(await sha256Hex(token))
      .first<SessionRow>();

    const now = Date.now();
    if (row && Date.parse(row.expires_at) > now) {
      const caller: Caller = {
        accountId: row.account_id,
        username: row.username,
        displayName: row.display_name,
        email: row.email,
        emailVerified: row.email_verified === 1,
        sessionId: row.session_id,
        via,
      };
      c.set("caller", caller);

      // First visit of the day (UTC): count the person as active today (admin dashboard, ADR
      // 0025) and slide the session. Once a day per session, so it costs one write a day.
      // A session that was never refreshed (still exactly its creation time) was opened today by a
      // sign-in or sign-up: that day counts too, or a fresh sign-in would never be counted.
      const firstToday =
        row.last_seen_at === row.created_at ||
        row.last_seen_at.slice(0, 10) !== new Date(now).toISOString().slice(0, 10);
      if (firstToday) c.executionCtx.waitUntil(recordActive(c.env, caller, c.req.raw).catch(() => undefined));
      if (firstToday || now - Date.parse(row.last_seen_at) > DAY_MS) {
        const end = slidExpiry(Date.parse(row.created_at), now);
        const expiresAt = new Date(end).toISOString();
        c.executionCtx.waitUntil(
          c.env.AUTH_DB.prepare("UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE id = ?")
            .bind(nowIso(), expiresAt, row.session_id)
            .run(),
        );
        if (via === "cookie")
          c.header(
            "Set-Cookie",
            serializeSessionCookie(token, {
              maxAgeSeconds: Math.max(0, Math.floor((end - now) / 1000)),
              secure: isSecure(c.req.url),
            }),
          );
      }
    }
  }
  await next();
};

export const requireCaller: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (!c.get("caller")) throw ApiError.unauthenticated();
  await next();
};

const READ_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Who may change things. An account that has not confirmed its email, or that is suspended
 * for breaking the rules (ADR 0016), can look around but not post, comment, sell or change
 * anything. Sign-in, sign-out and the email code routes under /auth stay open.
 */
export const guardWrites: MiddlewareHandler<AppEnv> = async (c, next) => {
  const caller = c.get("caller");
  const path = new URL(c.req.url).pathname;
  // A suspended person can still appeal (ADR 0031).
  if (
    caller &&
    !READ_METHODS.has(c.req.method) &&
    !path.startsWith("/api/v1/auth/") &&
    path !== "/api/v1/appeals"
  ) {
    if (!caller.emailVerified) throw ApiError.forbidden("Confirm your email first");
    const until = await c.env.MODERATION.suspendedUntil(caller.accountId);
    if (until) throw ApiError.suspended(until);
  }
  await next();
};

export function callerOf(c: { get(key: "caller"): Caller | null }): Caller {
  const caller = c.get("caller");
  if (!caller) throw ApiError.unauthenticated();
  return caller;
}
