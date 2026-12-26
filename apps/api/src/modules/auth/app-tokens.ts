/**
 * Sign-in for phone apps (ADR 0074). A phone's sign-in is a session like a browser's, but instead
 * of a cookie it gets a 15-minute access token and a 60-day refresh token. Every refresh swaps the
 * refresh token for a new pair; an old one used again means it was copied, so the session ends.
 * Only SHA-256 hashes of the tokens are stored.
 */
import type { AppDeviceInput, AppTokens, SignedInDevice } from "@revo/contracts";
import type { Env } from "../../env";
import { newId, randomToken, sha256Hex } from "../../lib/crypto";
import { ApiError } from "../../lib/errors";
import { DAY_MS, nowIso } from "../../lib/time";
import * as repo from "./repository";

export const ACCESS_TTL_MS = 15 * 60 * 1000;
/** A phone stays signed in while the app is opened at least once in 60 days. */
export const REFRESH_TTL_MS = 60 * DAY_MS;

const SIGN_IN_AGAIN = "Sign in again";

async function newPair(now: number): Promise<{ tokens: AppTokens; rows: repo.TokenRow[] }> {
  const tokens: AppTokens = {
    accessToken: randomToken(),
    accessExpiresAt: new Date(now + ACCESS_TTL_MS).toISOString(),
    refreshToken: randomToken(),
    refreshExpiresAt: new Date(now + REFRESH_TTL_MS).toISOString(),
  };
  const rows: repo.TokenRow[] = [
    { hash: await sha256Hex(tokens.accessToken), kind: "access", expiresAt: tokens.accessExpiresAt },
    { hash: await sha256Hex(tokens.refreshToken), kind: "refresh", expiresAt: tokens.refreshExpiresAt },
  ];
  return { tokens, rows };
}

/** Opens a phone session (ending this account's earlier one on the same phone) and returns its tokens. */
export async function createAppSession(
  env: Env,
  accountId: string,
  device: AppDeviceInput,
  userAgent: string | undefined,
): Promise<AppTokens> {
  const now = Date.now();
  const { tokens, rows } = await newPair(now);
  await repo.insertAppSessionRows(
    env,
    {
      id: newId(),
      accountId,
      // The session's own token is never handed out: a phone only ever holds the pair.
      tokenHash: await sha256Hex(randomToken()),
      now: new Date(now).toISOString(),
      expiresAt: tokens.refreshExpiresAt,
      userAgent: userAgent?.slice(0, 200) ?? null,
      deviceId: device.id,
      deviceName: device.name,
    },
    rows,
  );
  return tokens;
}

/** Swaps a refresh token for a new pair. Any doubt ends the session: the app then signs in again. */
export async function refreshAppTokens(env: Env, refreshToken: string, deviceId: string): Promise<AppTokens> {
  const hash = await sha256Hex(refreshToken);
  const row = await repo.refreshTokenRow(env, hash);
  if (!row || row.revoked_at) throw ApiError.unauthenticated(SIGN_IN_AGAIN);
  const now = Date.now();
  const stamp = new Date(now).toISOString();
  // Used before, or sent from another phone: someone has a copy. End the whole session.
  if (row.used_at || row.device_id !== deviceId || !(await repo.useRefreshTokenRow(env, hash, stamp))) {
    await repo.revokeSessionRow(env, row.session_id, stamp);
    throw ApiError.unauthenticated(SIGN_IN_AGAIN);
  }
  if (Date.parse(row.expires_at) <= now) throw ApiError.unauthenticated(SIGN_IN_AGAIN);
  const { tokens, rows } = await newPair(now);
  await repo.insertTokenPairRows(env, row.session_id, rows, stamp, tokens.refreshExpiresAt);
  return tokens;
}

/** The session of a phone's access token (the session middleware), or null. */
export async function sessionByAccessToken(env: Env, token: string) {
  return repo.sessionByAccessTokenRow(env, await sha256Hex(token), nowIso());
}

/** A short name for a browser session from its user agent, such as "Chrome on Android". */
export function browserName(userAgent: string | null): string {
  const ua = userAgent ?? "";
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /Firefox\//.test(ua)
      ? "Firefox"
      : /Chrome\//.test(ua)
        ? "Chrome"
        : /Safari\//.test(ua)
          ? "Safari"
          : "Browser";
  const system = /iPhone|iPad/.test(ua)
    ? "iPhone"
    : /Android/.test(ua)
      ? "Android"
      : /Mac OS X/.test(ua)
        ? "Mac"
        : /Windows/.test(ua)
          ? "Windows"
          : /Linux/.test(ua)
            ? "Linux"
            : null;
  return system ? `${browser} on ${system}` : browser;
}

/** Where someone is signed in, browsers and phones, last used first. */
export async function listDevices(env: Env, accountId: string, currentSessionId: string) {
  const rows = await repo.openSessionRows(env, accountId, nowIso());
  const devices: SignedInDevice[] = rows.map((row) => ({
    id: row.id,
    name: row.device_name ?? browserName(row.user_agent),
    app: row.device_id !== null,
    current: row.id === currentSessionId,
    createdAt: row.created_at,
    lastSeenAt: row.last_seen_at,
  }));
  return { devices };
}

/** Signs out one of my own sign-ins; someone else's (or an ended one) is not found. */
export async function revokeDevice(env: Env, accountId: string, sessionId: string) {
  if (!(await repo.revokeOwnSessionRow(env, accountId, sessionId, nowIso()))) throw ApiError.notFound();
}
