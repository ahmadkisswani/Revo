/**
 * What other modules may ask the auth module (ADR 0053): a module reads only its own database,
 * so others call these instead of querying the auth database themselves.
 */
import type { Env } from "../../env";
import {
  accountEmailRow,
  accountRowByEmail,
  accountRowsByIds,
  accountsCountRow,
  accountsPerDayRows,
  personalAccountRows,
} from "./repository";
import { sessionByTokenHashRow, slideSessionRow, type SessionRow } from "./repository";
import { accountAgeRowsByIds, openSessionIdRows } from "./repository";
export { sessionByAccessToken } from "./app-tokens";

/** A session not signed out, found by its token's hash, with its account (the session middleware). */
export function sessionByTokenHash(env: Env, tokenHash: string): Promise<SessionRow | null> {
  return sessionByTokenHashRow(env, tokenHash);
}

/** Which of these sign-ins are still open (push uses it to forget phones of ended ones, ADR 0080). */
export function openSessionIds(env: Env, ids: string[]): Promise<string[]> {
  return openSessionIdRows(env, ids, new Date().toISOString());
}

/** Saves a session's last use and its new end. */
export function slideSession(env: Env, id: string, lastSeenAt: string, expiresAt: string): Promise<void> {
  return slideSessionRow(env, id, lastSeenAt, expiresAt);
}

// ---------------------------------------------------------------- for admin and data export (ADR 0057)

/** How many accounts there are (the admin dashboard). */
export function accountsCount(env: Env): Promise<number> {
  return accountsCountRow(env);
}

/** Accounts made per day since that day (YYYY-MM-DD), for the admin dashboard. */
export function accountsPerDay(env: Env, since: string): Promise<{ day: string; n: number }[]> {
  return accountsPerDayRows(env, since);
}

/** The email of an account, or null when there is no such account. */
export function accountEmail(env: Env, id: string): Promise<string | null> {
  return accountEmailRow(env, id);
}

/** The account with this email (any case), or null. */
export function accountByEmail(env: Env, email: string) {
  return accountRowByEmail(env, email);
}

/** Accounts by id with email and name; missing ids are left out. */
export async function accountsByIds(
  env: Env,
  ids: string[],
): Promise<Map<string, { id: string; email: string; display_name: string }>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map();
  return new Map((await accountRowsByIds(env, unique)).map((row) => [row.id, row]));
}

/** Someone's account, sign-in methods, passkeys and sessions for "download my data" (ADR 0057). */
export function personalAccountData(env: Env, me: string) {
  return personalAccountRows(env, me);
}

/** Email and creation time of accounts by id, for the AI's report rules (ADR 0067). */
export async function accountAgesByIds(
  env: Env,
  ids: string[],
): Promise<Map<string, { id: string; email: string; created_at: string }>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map();
  return new Map((await accountAgeRowsByIds(env, unique)).map((row) => [row.id, row]));
}
