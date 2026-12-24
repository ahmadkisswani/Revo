import type { Env } from "../../env";

/**
 * All SQL of the admin module (ADR 0052). No rules here: the service decides, this only reads
 * and writes rows. The admin module owns one table, `admins` (in AUTH_DB, ADR 0048); dashboard
 * counts and account names come from the other modules' public functions (ADR 0057).
 */

// ---------------------------------------------------------------- admins (ADR 0048)

export const isAdminRow = async (env: Env, accountId: string) =>
  (await env.AUTH_DB.prepare("SELECT 1 AS x FROM admins WHERE account_id = ?").bind(accountId).first()) !==
  null;

/** Admins added in the app, oldest first. */
export const adminRows = (env: Env) =>
  env.AUTH_DB.prepare("SELECT account_id, created_at FROM admins ORDER BY created_at")
    .all<{ account_id: string; created_at: string }>()
    .then((r) => r.results);

/** True when the row was added (false: already an admin). */
export const insertAdmin = async (env: Env, accountId: string, by: string, at: string) =>
  !!(
    await env.AUTH_DB.prepare(
      "INSERT INTO admins (account_id, added_by, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING",
    )
      .bind(accountId, by, at)
      .run()
  ).meta.changes;

/** True when a row was removed. */
export const deleteAdmin = async (env: Env, accountId: string) =>
  !!(await env.AUTH_DB.prepare("DELETE FROM admins WHERE account_id = ?").bind(accountId).run()).meta.changes;
