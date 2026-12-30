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
import { signInEnded } from "./ended";
import * as repo from "./repository";

export const ACCESS_TTL_MS = 15 * 60 * 1000;
/** A phone stays signed in while the app is opened at least once in 60 days... */
export const REFRESH_TTL_MS = 60 * DAY_MS;
/** ...but at most 365 days after it signed in; then it signs in again. */
export const APP_SESSION_MAX_MS = 365 * DAY_MS;
/** How long a just-swapped refresh token still works from the same phone (two refreshes at once). */
export const REFRESH_GRACE_MS = 30_000;

/** The end of a refresh token made now: 60 days ahead, never past 365 days; null once that is over. */
export function refreshEnd(sessionCreatedAt: number, now: number): number | null {
  const last = sessionCreatedAt + APP_SESSION_MAX_MS;
  return now >= last ? null : Math.min(now + REFRESH_TTL_MS, last);
}

/**
 * A used refresh token sent again. From the same phone within 30 seconds it is the app's own
 * second request (or a retry after a lost answer); anything else means someone has a copy.
 */
export function reuseVerdict(usedAt: string, now: number, sameDevice: boolean): "grace" | "stolen" {
  return sameDevice && now - Date.parse(usedAt) <= REFRESH_GRACE_MS ? "grace" : "stolen";
}

const SIGN_IN_AGAIN = "Sign in again";

async function newPair(now: number, end: number): Promise<{ tokens: AppTokens; rows: repo.TokenRow[] }> {
  const tokens: AppTokens = {
    accessToken: randomToken(),
    accessExpiresAt: new Date(Math.min(now + ACCESS_TTL_MS, end)).toISOString(),
    refreshToken: randomToken(),
    refreshExpiresAt: new Date(end).toISOString(),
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
  const { tokens, rows } = await newPair(now, refreshEnd(now, now)!);
  const replaced = await repo.insertAppSessionRows(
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
  // The phone's old sign-in ended: so does its live connection.
  for (const id of replaced) await signInEnded(env, accountId, id);
  return tokens;
}

export type RefreshDecision = "rotate" | "grace" | "stolen" | "ended";

/**
 * What to do with a refresh token. rotate: unused, swap it. grace: this phone swapped it less than
 * 30 seconds ago (two refreshes at once, or a lost answer): give another pair of the same sign-in.
 * stolen: reused later, or from another phone: end the sign-in. ended: run out, or signed out.
 */
export function refreshDecision(row: repo.RefreshTokenRow, deviceId: string, now: number): RefreshDecision {
  if (row.revoked_at) return "ended";
  if (row.device_id !== deviceId) return "stolen";
  if (row.used_at && (row.grace_at || reuseVerdict(row.used_at, now, true) === "stolen")) return "stolen";
  if (Date.parse(row.expires_at) <= now || refreshEnd(Date.parse(row.session_created_at), now) === null)
    return "ended";
  return row.used_at ? "grace" : "rotate";
}

/** Swaps a refresh token for a new pair (see refreshDecision). */
export async function refreshAppTokens(env: Env, refreshToken: string, deviceId: string): Promise<AppTokens> {
  const hash = await sha256Hex(refreshToken);
  for (let attempt = 0; attempt < 2; attempt++) {
    const row = await repo.refreshTokenRow(env, hash);
    if (!row) break;
    const now = Date.now();
    const stamp = new Date(now).toISOString();
    const decision = refreshDecision(row, deviceId, now);
    if (decision === "ended") break;
    if (decision === "stolen") {
      await repo.revokeSessionRow(env, row.session_id, stamp);
      await signInEnded(env, row.account_id, row.session_id);
      break;
    }
    const { tokens, rows } = await newPair(now, refreshEnd(Date.parse(row.session_created_at), now)!);
    const claimId = newId();
    const args = [env, hash, claimId, row.session_id, rows, stamp, tokens.refreshExpiresAt] as const;
    if (decision === "rotate") {
      // Marking the old token used and saving the new pair is one batch: if it fails, nothing
      // changed and the app can try again. Lost to a parallel request: look again (now "grace").
      if (await repo.rotateRefreshTokenRows(...args)) return tokens;
      continue;
    }
    // One resend per token: if a parallel request took the grace first, this one is a copy.
    if (await repo.graceRefreshTokenRows(...args)) return tokens;
    await repo.revokeSessionRow(env, row.session_id, stamp);
    await signInEnded(env, row.account_id, row.session_id);
    break;
  }
  throw ApiError.unauthenticated(SIGN_IN_AGAIN);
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
  await signInEnded(env, accountId, sessionId);
}
