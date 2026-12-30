/**
 * All SQL of the auth module (ADR 0056). No rules here (codes, limits, who may sign in, the order
 * of an account's removal): the services decide; these functions only read and write rows of
 * the auth database.
 */
import type { Env } from "../../env";
import type { RevoEvent } from "../../events";
import { outboxInsert } from "../../lib/outbox";

// ---------------------------------------------------------------- accounts

export interface AccountSummary {
  id: string;
  email: string;
  username: string;
  display_name: string;
  email_verified: number;
}

export interface AccountRow extends AccountSummary {
  password_hash: string;
}

const SUMMARY = "id, email, username, display_name, email_verified";

export const emailTaken = async (env: Env, email: string) =>
  (await env.AUTH_DB.prepare("SELECT 1 FROM accounts WHERE email = ?").bind(email).first()) !== null;

export const accountSummaryById = (env: Env, id: string) =>
  env.AUTH_DB.prepare(`SELECT ${SUMMARY} FROM accounts WHERE id = ?`).bind(id).first<AccountSummary>();

export const accountSummaryByEmail = (env: Env, email: string) =>
  env.AUTH_DB.prepare(`SELECT ${SUMMARY} FROM accounts WHERE email = ?`).bind(email).first<AccountSummary>();

/** With the password hash, for a password sign-in. */
export const accountWithPasswordByEmail = (env: Env, email: string) =>
  env.AUTH_DB.prepare(`SELECT ${SUMMARY}, password_hash FROM accounts WHERE email = ?`)
    .bind(email)
    .first<AccountRow>();

/**
 * A new account, its `user.registered` event and (for Google) its first identity, in one batch:
 * all saved or none. Throws D1's unique-constraint error on a taken email or username.
 */
export async function insertAccount(
  env: Env,
  account: AccountSummary & { password_hash: string; created_at: string },
  event: RevoEvent,
  google?: { subject: string; email: string; createdAt: string; photo: string | null },
): Promise<void> {
  const db = env.AUTH_DB;
  await db.batch([
    db
      .prepare(
        "INSERT INTO accounts (id, email, username, display_name, password_hash, email_verified, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      )
      .bind(
        account.id,
        account.email,
        account.username,
        account.display_name,
        account.password_hash,
        account.email_verified,
        account.created_at,
      ),
    outboxInsert(db, event),
    ...(google
      ? [
          db
            .prepare(
              "INSERT INTO identities (provider, subject, account_id, email, created_at, photo_url) VALUES ('google', ?, ?, ?, ?, ?)",
            )
            .bind(google.subject, account.id, google.email, google.createdAt, google.photo),
        ]
      : []),
  ]);
}

/** New password, email confirmed, every session signed out and the email codes used up, in one batch. */
export async function savePasswordReset(env: Env, id: string, passwordHash: string, now: string) {
  const db = env.AUTH_DB;
  await db.batch([
    db
      .prepare("UPDATE accounts SET password_hash = ?, email_verified = 1 WHERE id = ?")
      .bind(passwordHash, id),
    db
      .prepare("UPDATE sessions SET revoked_at = ? WHERE account_id = ? AND revoked_at IS NULL")
      .bind(now, id),
    db.prepare("DELETE FROM email_codes WHERE account_id = ?").bind(id),
  ]);
}

/** Email confirmed and the email codes used up, in one batch. */
export async function saveEmailVerified(env: Env, id: string) {
  const db = env.AUTH_DB;
  await db.batch([
    db.prepare("UPDATE accounts SET email_verified = 1 WHERE id = ?").bind(id),
    db.prepare("DELETE FROM email_codes WHERE account_id = ?").bind(id),
  ]);
}

// ---------------------------------------------------------------- sessions

export interface SessionRow {
  session_id: string;
  created_at: string;
  last_seen_at: string;
  expires_at: string;
  account_id: string;
  username: string;
  display_name: string;
  email: string;
  email_verified: number;
  /** Phone sessions only: when this access token runs out. */
  access_expires_at?: string;
  /** Phone sessions only: the phone's own id (X-Revo-Device-Id at sign-in). */
  device_id?: string | null;
}

export async function insertSession(
  env: Env,
  row: {
    id: string;
    accountId: string;
    tokenHash: string;
    now: string;
    expiresAt: string;
    userAgent: string | null;
  },
) {
  await env.AUTH_DB.prepare(
    "INSERT INTO sessions (id, account_id, token_hash, created_at, last_seen_at, expires_at, user_agent) VALUES (?, ?, ?, ?, ?, ?, ?)",
  )
    .bind(row.id, row.accountId, row.tokenHash, row.now, row.now, row.expiresAt, row.userAgent)
    .run();
}

export async function revokeSessionRow(env: Env, id: string, now: string) {
  await env.AUTH_DB.prepare("UPDATE sessions SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL")
    .bind(now, id)
    .run();
}

/** A session that was not signed out, with its account. */
export const sessionByTokenHashRow = (env: Env, tokenHash: string) =>
  env.AUTH_DB.prepare(
    `SELECT s.id AS session_id, s.created_at, s.last_seen_at, s.expires_at,
            a.id AS account_id, a.username, a.display_name, a.email, a.email_verified
       FROM sessions s JOIN accounts a ON a.id = s.account_id
      WHERE s.token_hash = ? AND s.revoked_at IS NULL`,
  )
    .bind(tokenHash)
    .first<SessionRow>();

export async function slideSessionRow(env: Env, id: string, lastSeenAt: string, expiresAt: string) {
  await env.AUTH_DB.prepare("UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE id = ?")
    .bind(lastSeenAt, expiresAt, id)
    .run();
}

// ---------------------------------------------------------------- email codes

export type CodePurpose = "verify" | "reset" | "delete";

/** The delete code has its own table (the email_codes purpose list is fixed; ADR 0043). */
const tableOf = (purpose: CodePurpose) => (purpose === "delete" ? "deletion_codes" : "email_codes");

/**
 * Saves a new code unless the last one is newer than `resendBefore` or `maxSends` were sent since
 * `hourAgo`. The check and the save are one statement. Returns whether a code was saved.
 */
export async function upsertCode(
  env: Env,
  p: {
    accountId: string;
    purpose: CodePurpose;
    codeHash: string;
    now: string;
    expiresAt: string;
    hourAgo: string;
    resendBefore: string;
    maxSends: number;
  },
): Promise<boolean> {
  const result = await env.AUTH_DB.prepare(
    `INSERT INTO ${tableOf(p.purpose)} (account_id, purpose, code_hash, attempts, sent_count, window_start, created_at, expires_at)
     VALUES (?1, ?2, ?3, 0, 1, ?4, ?4, ?5)
     ON CONFLICT (account_id, purpose) DO UPDATE SET
       code_hash = excluded.code_hash,
       attempts = 0,
       sent_count = CASE WHEN window_start > ?6 THEN sent_count + 1 ELSE 1 END,
       window_start = CASE WHEN window_start > ?6 THEN window_start ELSE excluded.window_start END,
       created_at = excluded.created_at,
       expires_at = excluded.expires_at
     WHERE created_at <= ?7
       AND NOT (window_start > ?6 AND sent_count >= ?8)`,
  )
    .bind(p.accountId, p.purpose, p.codeHash, p.now, p.expiresAt, p.hourAgo, p.resendBefore, p.maxSends)
    .run();
  return result.meta.changes > 0;
}

/** Drops the code saved at `createdAt` (its email could not be sent). */
export async function dropCode(env: Env, accountId: string, purpose: CodePurpose, createdAt: string) {
  await env.AUTH_DB.prepare(
    `DELETE FROM ${tableOf(purpose)} WHERE account_id = ? AND purpose = ? AND created_at = ?`,
  )
    .bind(accountId, purpose, createdAt)
    .run();
}

/** Counts one try, if fewer than `maxAttempts` were made; returns the code's hash and end. */
export const countCodeAttempt = (env: Env, accountId: string, purpose: CodePurpose, maxAttempts: number) =>
  env.AUTH_DB.prepare(
    `UPDATE ${tableOf(purpose)} SET attempts = attempts + 1
      WHERE account_id = ? AND purpose = ? AND attempts < ?
      RETURNING code_hash, expires_at`,
  )
    .bind(accountId, purpose, maxAttempts)
    .first<{ code_hash: string; expires_at: string }>();

export const codeExists = async (env: Env, accountId: string, purpose: CodePurpose) =>
  (await env.AUTH_DB.prepare(`SELECT 1 FROM ${tableOf(purpose)} WHERE account_id = ? AND purpose = ?`)
    .bind(accountId, purpose)
    .first()) !== null;

// ---------------------------------------------------------------- Google identities

/** The account a Google account was linked to. */
export const accountOfGoogleSubject = (env: Env, subject: string) =>
  env.AUTH_DB.prepare(
    `SELECT a.id, a.email, a.username, a.display_name, a.email_verified FROM identities i JOIN accounts a ON a.id = i.account_id
      WHERE i.provider = 'google' AND i.subject = ?`,
  )
    .bind(subject)
    .first<AccountSummary>();

export async function saveGooglePhotoUrl(env: Env, subject: string, photo: string | null) {
  await env.AUTH_DB.prepare("UPDATE identities SET photo_url = ? WHERE provider = 'google' AND subject = ?")
    .bind(photo, subject)
    .run();
}

export const ownerOfGoogleSubject = (env: Env, subject: string) =>
  env.AUTH_DB.prepare("SELECT account_id FROM identities WHERE provider = 'google' AND subject = ?")
    .bind(subject)
    .first<{ account_id: string }>()
    .then((row) => row?.account_id ?? null);

/** Links (or refreshes) a Google identity; confirms the account's email when it is the same one. */
export async function saveGoogleLink(
  env: Env,
  p: { accountId: string; subject: string; email: string; now: string; photo: string | null },
) {
  const db = env.AUTH_DB;
  await db.batch([
    db
      .prepare(
        `INSERT INTO identities (provider, subject, account_id, email, created_at, photo_url) VALUES ('google', ?, ?, ?, ?, ?)
         ON CONFLICT (provider, subject) DO UPDATE SET photo_url = excluded.photo_url`,
      )
      .bind(p.subject, p.accountId, p.email, p.now, p.photo),
    db
      .prepare("UPDATE accounts SET email_verified = 1 WHERE id = ? AND email = ?")
      .bind(p.accountId, p.email),
  ]);
}

export const firstGoogleIdentity = (env: Env, accountId: string) =>
  env.AUTH_DB.prepare(
    "SELECT email FROM identities WHERE provider = 'google' AND account_id = ? ORDER BY created_at LIMIT 1",
  )
    .bind(accountId)
    .first<{ email: string }>();

export const savedGooglePhotoUrl = (env: Env, accountId: string) =>
  env.AUTH_DB.prepare(
    "SELECT photo_url FROM identities WHERE provider = 'google' AND account_id = ? AND photo_url IS NOT NULL ORDER BY created_at LIMIT 1",
  )
    .bind(accountId)
    .first<{ photo_url: string }>()
    .then((row) => row?.photo_url ?? null);

// ---------------------------------------------------------------- passkeys

export interface PasskeyRow {
  id: string;
  account_id: string;
  public_key: string;
  counter: number;
  transports: string | null;
  device_name: string;
  backed_up: number;
  created_at: string;
  last_used_at: string | null;
}

/** Saves a challenge, sweeping expired ones on the way. */
export async function insertChallenge(
  env: Env,
  p: {
    id: string;
    challenge: string;
    purpose: string;
    accountId: string | null;
    now: string;
    expiresAt: string;
  },
) {
  const db = env.AUTH_DB;
  await db.batch([
    db.prepare("DELETE FROM passkey_challenges WHERE expires_at < ?").bind(p.now),
    db
      .prepare(
        "INSERT INTO passkey_challenges (id, challenge, purpose, account_id, expires_at) VALUES (?, ?, ?, ?, ?)",
      )
      .bind(p.id, p.challenge, p.purpose, p.accountId, p.expiresAt),
  ]);
}

/** Deletes a challenge and returns it: it can be used once. */
export const takeChallengeRow = (env: Env, id: string) =>
  env.AUTH_DB.prepare(
    "DELETE FROM passkey_challenges WHERE id = ? RETURNING challenge, purpose, account_id, expires_at",
  )
    .bind(id)
    .first<{ challenge: string; purpose: string; account_id: string | null; expires_at: string }>();

export const passkeyRowsOf = (env: Env, accountId: string) =>
  env.AUTH_DB.prepare("SELECT * FROM passkeys WHERE account_id = ? ORDER BY created_at DESC")
    .bind(accountId)
    .all<PasskeyRow>()
    .then((r) => r.results);

export const passkeyIdsOf = (env: Env, accountId: string) =>
  env.AUTH_DB.prepare("SELECT id, transports FROM passkeys WHERE account_id = ?")
    .bind(accountId)
    .all<{ id: string; transports: string | null }>()
    .then((r) => r.results);

/** Throws D1's unique-constraint error when the passkey is already saved. */
export async function insertPasskey(env: Env, row: PasskeyRow) {
  await env.AUTH_DB.prepare(
    `INSERT INTO passkeys (id, account_id, public_key, counter, transports, device_name, backed_up, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      row.id,
      row.account_id,
      row.public_key,
      row.counter,
      row.transports,
      row.device_name,
      row.backed_up,
      row.created_at,
    )
    .run();
}

export const passkeyById = (env: Env, id: string) =>
  env.AUTH_DB.prepare("SELECT * FROM passkeys WHERE id = ?").bind(id).first<PasskeyRow>();

export async function savePasskeyUse(env: Env, id: string, counter: number, at: string) {
  await env.AUTH_DB.prepare("UPDATE passkeys SET counter = ?, last_used_at = ? WHERE id = ?")
    .bind(counter, at, id)
    .run();
}

/** Returns whether a passkey of this account was deleted. */
export const deletePasskeyRow = async (env: Env, id: string, accountId: string) =>
  (
    await env.AUTH_DB.prepare("DELETE FROM passkeys WHERE id = ? AND account_id = ?")
      .bind(id, accountId)
      .run()
  ).meta.changes > 0;

// ---------------------------------------------------------------- account deletion (ADR 0043)

/** Starts the wait, signs out every session and uses up the delete code, in one batch. */
export async function saveDeletionRequest(env: Env, id: string, deleteAfter: string, now: string) {
  const db = env.AUTH_DB;
  await db.batch([
    db.prepare("UPDATE accounts SET delete_after = ?, purge_attempts = 0 WHERE id = ?").bind(deleteAfter, id),
    db
      .prepare("UPDATE sessions SET revoked_at = ? WHERE account_id = ? AND revoked_at IS NULL")
      .bind(now, id),
    db.prepare("DELETE FROM deletion_codes WHERE account_id = ?").bind(id),
  ]);
}

/** Clears a pending deletion; returns whether there was one. */
export const clearDeletionRow = async (env: Env, id: string) =>
  (await env.AUTH_DB.prepare(
    "UPDATE accounts SET delete_after = NULL WHERE id = ? AND delete_after IS NOT NULL RETURNING id",
  )
    .bind(id)
    .first()) !== null;

/** Accounts whose wait ended by `now` (or `force`): fewest failed purges first, then oldest. */
export const dueAccountIds = (env: Env, now: string, force: string | null, limit: number) =>
  env.AUTH_DB.prepare(
    `SELECT id FROM accounts
      WHERE delete_after IS NOT NULL AND (delete_after <= ?1 OR id = ?2)
      ORDER BY purge_attempts, delete_after LIMIT ?3`,
  )
    .bind(now, force, limit)
    .all<{ id: string }>()
    .then((r) => r.results.map((row) => row.id));

/** One more failed purge for this account; it moves behind the accounts that failed less. */
export const recordPurgeFailure = (env: Env, id: string) =>
  env.AUTH_DB.prepare("UPDATE accounts SET purge_attempts = purge_attempts + 1 WHERE id = ?").bind(id).run();

/** Deletes the account and everything of it in the auth database, in one batch. */
export async function deleteAccountRows(env: Env, id: string) {
  const db = env.AUTH_DB;
  await db.batch([
    db
      .prepare(
        "DELETE FROM session_tokens WHERE session_id IN (SELECT id FROM sessions WHERE account_id = ?)",
      )
      .bind(id),
    db.prepare("DELETE FROM sessions WHERE account_id = ?").bind(id),
    db.prepare("DELETE FROM admins WHERE account_id = ?").bind(id),
    db.prepare("DELETE FROM passkeys WHERE account_id = ?").bind(id),
    db.prepare("DELETE FROM passkey_challenges WHERE account_id = ?").bind(id),
    db.prepare("DELETE FROM identities WHERE account_id = ?").bind(id),
    db.prepare("DELETE FROM email_codes WHERE account_id = ?").bind(id),
    db.prepare("DELETE FROM deletion_codes WHERE account_id = ?").bind(id),
    db.prepare("DELETE FROM accounts WHERE id = ?").bind(id),
  ]);
}

// ---------------------------------------------------------------- for admin and data export (ADR 0057)

export const accountsCountRow = (env: Env) =>
  env.AUTH_DB.prepare("SELECT COUNT(*) AS n FROM accounts")
    .first<{ n: number }>()
    .then((row) => row?.n ?? 0);

/** Accounts made per day since that day. */
export const accountsPerDayRows = (env: Env, since: string) =>
  env.AUTH_DB.prepare(
    "SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS n FROM accounts WHERE created_at >= ? GROUP BY day ORDER BY day",
  )
    .bind(since)
    .all<{ day: string; n: number }>()
    .then((r) => r.results);

export const accountEmailRow = (env: Env, id: string) =>
  env.AUTH_DB.prepare("SELECT email FROM accounts WHERE id = ?")
    .bind(id)
    .first<{ email: string }>()
    .then((row) => row?.email ?? null);

export const accountRowByEmail = (env: Env, email: string) =>
  env.AUTH_DB.prepare("SELECT id, email, display_name FROM accounts WHERE email = ? COLLATE NOCASE")
    .bind(email)
    .first<{ id: string; email: string; display_name: string }>();

export const accountRowsByIds = (env: Env, ids: string[]) =>
  env.AUTH_DB.prepare(
    "SELECT id, email, display_name FROM accounts WHERE id IN (SELECT value FROM json_each(?))",
  )
    .bind(JSON.stringify(ids))
    .all<{ id: string; email: string; display_name: string }>()
    .then((r) => r.results);

/** Someone's account, sign-in methods, passkeys and sessions, as stored ("download my data"). */
export async function personalAccountRows(env: Env, me: string) {
  const [account, signInMethods, passkeys, sessions] = await env.AUTH_DB.batch<Record<string, unknown>>([
    env.AUTH_DB.prepare(
      "SELECT id, email, username, display_name, email_verified, created_at FROM accounts WHERE id = ?",
    ).bind(me),
    env.AUTH_DB.prepare("SELECT provider, email, created_at FROM identities WHERE account_id = ?").bind(me),
    env.AUTH_DB.prepare("SELECT * FROM passkeys WHERE account_id = ?").bind(me),
    env.AUTH_DB.prepare(
      "SELECT created_at, last_seen_at, expires_at, revoked_at, user_agent FROM sessions WHERE account_id = ?",
    ).bind(me),
  ]);
  return {
    account: account!.results,
    signInMethods: signInMethods!.results,
    passkeys: passkeys!.results,
    sessions: sessions!.results,
  };
}

/** When each account was made, with its email (the AI's report rules, ADR 0067). */
export const accountAgeRowsByIds = (env: Env, ids: string[]) =>
  env.AUTH_DB.prepare(
    "SELECT id, email, created_at FROM accounts WHERE id IN (SELECT value FROM json_each(?))",
  )
    .bind(JSON.stringify(ids))
    .all<{ id: string; email: string; created_at: string }>()
    .then((r) => r.results);

// ---------------------------------------------------------------- phone app tokens (ADR 0074)

export interface TokenRow {
  hash: string;
  kind: "access" | "refresh";
  expiresAt: string;
}

const insertToken = (db: D1Database, sessionId: string, token: TokenRow, now: string) =>
  db
    .prepare(
      "INSERT INTO session_tokens (token_hash, session_id, kind, created_at, expires_at) VALUES (?, ?, ?, ?, ?)",
    )
    .bind(token.hash, sessionId, token.kind, now, token.expiresAt);

/** Ends this account's earlier sign-ins on the same phone (returns their ids), then opens the new one. */
export async function insertAppSessionRows(
  env: Env,
  row: {
    id: string;
    accountId: string;
    tokenHash: string;
    now: string;
    expiresAt: string;
    userAgent: string | null;
    deviceId: string;
    deviceName: string;
  },
  tokens: TokenRow[],
): Promise<string[]> {
  const db = env.AUTH_DB;
  const [replaced] = await db.batch<{ id: string }>([
    db
      .prepare(
        "UPDATE sessions SET revoked_at = ? WHERE account_id = ? AND device_id = ? AND revoked_at IS NULL RETURNING id",
      )
      .bind(row.now, row.accountId, row.deviceId),
    db
      .prepare(
        `INSERT INTO sessions (id, account_id, token_hash, created_at, last_seen_at, expires_at, user_agent, device_id, device_name)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        row.id,
        row.accountId,
        row.tokenHash,
        row.now,
        row.now,
        row.expiresAt,
        row.userAgent,
        row.deviceId,
        row.deviceName,
      ),
    ...tokens.map((token) => insertToken(db, row.id, token, row.now)),
  ]);
  return replaced!.results.map((r) => r.id);
}

/** The session of an access token that has not run out, when the session was not signed out. */
export const sessionByAccessTokenRow = (env: Env, tokenHash: string, now: string) =>
  env.AUTH_DB.prepare(
    `SELECT s.id AS session_id, s.created_at, s.last_seen_at, s.expires_at, t.expires_at AS access_expires_at, s.device_id,
            a.id AS account_id, a.username, a.display_name, a.email, a.email_verified
       FROM session_tokens t
       JOIN sessions s ON s.id = t.session_id
       JOIN accounts a ON a.id = s.account_id
      WHERE t.token_hash = ? AND t.kind = 'access' AND t.expires_at > ? AND s.revoked_at IS NULL`,
  )
    .bind(tokenHash, now)
    .first<SessionRow>();

export interface RefreshTokenRow {
  session_id: string;
  expires_at: string;
  used_at: string | null;
  /** When its one resend was allowed (two refreshes at once); a second resend is a copy. */
  grace_at: string | null;
  device_id: string | null;
  revoked_at: string | null;
  /** When the phone signed in (the 365-day end counts from here). */
  session_created_at: string;
  account_id: string;
}

/** A refresh token with its session, used or not. */
export const refreshTokenRow = (env: Env, tokenHash: string) =>
  env.AUTH_DB.prepare(
    `SELECT t.session_id, t.expires_at, t.used_at, t.grace_at, s.device_id, s.revoked_at, s.created_at AS session_created_at,
            s.account_id
       FROM session_tokens t JOIN sessions s ON s.id = t.session_id
      WHERE t.token_hash = ? AND t.kind = 'refresh'`,
  )
    .bind(tokenHash)
    .first<RefreshTokenRow>();

/** Saves the new pair of a session and moves its end, in one batch. */
export async function insertTokenPairRows(
  env: Env,
  sessionId: string,
  tokens: TokenRow[],
  now: string,
  expiresAt: string,
) {
  const db = env.AUTH_DB;
  await db.batch([
    ...tokens.map((token) => insertToken(db, sessionId, token, now)),
    db
      .prepare("UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE id = ?")
      .bind(now, expiresAt, sessionId),
  ]);
}

export interface DeviceRow {
  id: string;
  created_at: string;
  last_seen_at: string;
  user_agent: string | null;
  device_id: string | null;
  device_name: string | null;
}

/** Someone's sessions that are still open, last used first. */
export async function openSessionRows(env: Env, accountId: string, now: string): Promise<DeviceRow[]> {
  const { results } = await env.AUTH_DB.prepare(
    `SELECT id, created_at, last_seen_at, user_agent, device_id, device_name FROM sessions
      WHERE account_id = ? AND revoked_at IS NULL AND expires_at > ?
      ORDER BY last_seen_at DESC LIMIT 100`,
  )
    .bind(accountId, now)
    .all<DeviceRow>();
  return results;
}

/** Signs out one of this account's sessions; false when there is no such open session. */
export async function revokeOwnSessionRow(env: Env, accountId: string, id: string, now: string) {
  const result = await env.AUTH_DB.prepare(
    "UPDATE sessions SET revoked_at = ? WHERE id = ? AND account_id = ? AND revoked_at IS NULL",
  )
    .bind(now, id, accountId)
    .run();
  return result.meta.changes === 1;
}

/** The new pair and the session's new end, saved only if `claimId` just claimed the old token. */
function pairIfClaimed(
  db: D1Database,
  oldHash: string,
  claimId: string,
  sessionId: string,
  tokens: TokenRow[],
  now: string,
  expiresAt: string,
) {
  const claimed = "EXISTS (SELECT 1 FROM session_tokens WHERE token_hash = ? AND claim_id = ?)";
  return [
    ...tokens.map((token) =>
      db
        .prepare(
          `INSERT INTO session_tokens (token_hash, session_id, kind, created_at, expires_at)
           SELECT ?, ?, ?, ?, ? WHERE ${claimed}`,
        )
        .bind(token.hash, sessionId, token.kind, now, token.expiresAt, oldHash, claimId),
    ),
    db
      .prepare(`UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE id = ? AND ${claimed}`)
      .bind(now, expiresAt, sessionId, oldHash, claimId),
  ];
}

/**
 * In one batch: marks the refresh token used (only if it was not), and only then saves the new pair
 * and moves the session's end. False when another request used the token first (nothing saved).
 */
export async function rotateRefreshTokenRows(
  env: Env,
  oldHash: string,
  claimId: string,
  sessionId: string,
  tokens: TokenRow[],
  now: string,
  expiresAt: string,
): Promise<boolean> {
  const db = env.AUTH_DB;
  const [claim] = await db.batch([
    db
      .prepare(
        "UPDATE session_tokens SET used_at = ?, claim_id = ? WHERE token_hash = ? AND kind = 'refresh' AND used_at IS NULL",
      )
      .bind(now, claimId, oldHash),
    ...pairIfClaimed(db, oldHash, claimId, sessionId, tokens, now, expiresAt),
  ]);
  return claim!.meta.changes === 1;
}

/** The same for the one allowed resend of a used token: false when its grace was already taken. */
export async function graceRefreshTokenRows(
  env: Env,
  oldHash: string,
  claimId: string,
  sessionId: string,
  tokens: TokenRow[],
  now: string,
  expiresAt: string,
): Promise<boolean> {
  const db = env.AUTH_DB;
  const [claim] = await db.batch([
    db
      .prepare(
        `UPDATE session_tokens SET grace_at = ?, claim_id = ?
          WHERE token_hash = ? AND kind = 'refresh' AND used_at IS NOT NULL AND grace_at IS NULL`,
      )
      .bind(now, claimId, oldHash),
    ...pairIfClaimed(db, oldHash, claimId, sessionId, tokens, now, expiresAt),
  ]);
  return claim!.meta.changes === 1;
}

/** Which of these sign-ins are still open (not signed out, not run out). A long list is one JSON value. */
export async function openSessionIdRows(env: Env, ids: string[], now: string): Promise<string[]> {
  if (ids.length === 0) return [];
  const { results } = await env.AUTH_DB.prepare(
    "SELECT id FROM sessions WHERE id IN (SELECT value FROM json_each(?)) AND revoked_at IS NULL AND expires_at > ?",
  )
    .bind(JSON.stringify(ids), now)
    .all<{ id: string }>();
  return results.map((r) => r.id);
}
