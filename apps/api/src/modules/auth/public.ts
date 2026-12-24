/**
 * What other modules may ask the auth module (ADR 0053): a module reads only its own database,
 * so others call these instead of querying the auth database themselves.
 */
import type { Env } from "../../env";
import { emailOfAccount, sessionByTokenHashRow, slideSessionRow, type SessionRow } from "./repository";

/** The account's email (null if there is no such account). */
export function accountEmail(env: Env, id: string): Promise<string | null> {
  return emailOfAccount(env, id);
}

/** A session not signed out, found by its token's hash, with its account (the session middleware). */
export function sessionByTokenHash(env: Env, tokenHash: string): Promise<SessionRow | null> {
  return sessionByTokenHashRow(env, tokenHash);
}

/** Saves a session's last use and its new end. */
export function slideSession(env: Env, id: string, lastSeenAt: string, expiresAt: string): Promise<void> {
  return slideSessionRow(env, id, lastSeenAt, expiresAt);
}
