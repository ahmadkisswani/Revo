import type { Env } from "../../env";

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
