import type { DayCount } from "@revo/contracts";
import type { Env } from "../../env";

/**
 * All SQL of the admin module (ADR 0052). No rules here: the service decides, this only reads
 * and writes rows.
 */

// ---------------------------------------------------------------- dashboard counts

/** Rows made per day since that day, for any table with created_at. */
export const createdPerDay = (db: D1Database, table: string, since: string) =>
  db
    .prepare(
      `SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS n FROM ${table} WHERE created_at >= ? GROUP BY day ORDER BY day`,
    )
    .bind(since)
    .all<DayCount>()
    .then((r) => r.results);

export const countAccounts = (env: Env) =>
  env.AUTH_DB.prepare("SELECT COUNT(*) AS n FROM accounts")
    .first<{ n: number }>()
    .then((row) => row?.n ?? 0);

/** People active on each day since that day. */
export const activePerDay = (env: Env, since: string) =>
  env.ANALYTICS_DB.prepare(
    "SELECT day, COUNT(*) AS n FROM active_days WHERE day >= ? GROUP BY day ORDER BY day",
  )
    .bind(since)
    .all<DayCount>()
    .then((r) => r.results);

export const activeOn = (env: Env, day: string) =>
  env.ANALYTICS_DB.prepare("SELECT COUNT(*) AS n FROM active_days WHERE day = ?")
    .bind(day)
    .first<{ n: number }>()
    .then((row) => row?.n ?? 0);

/** Different people active from that day on. */
export const activeSince = (env: Env, since: string) =>
  env.ANALYTICS_DB.prepare("SELECT COUNT(DISTINCT account_id) AS n FROM active_days WHERE day >= ?")
    .bind(since)
    .first<{ n: number }>()
    .then((row) => row?.n ?? 0);

/** The most common countries, platforms or apps among people active since that day. */
export const topActiveBy = (env: Env, column: "country" | "platform" | "app", since: string) =>
  env.ANALYTICS_DB.prepare(
    `SELECT ${column} AS name, COUNT(DISTINCT account_id) AS n FROM active_days WHERE day >= ? GROUP BY ${column} ORDER BY n DESC LIMIT 250`,
  )
    .bind(since)
    .all<{ name: string; n: number }>()
    .then((r) => r.results);

/** Requests, errors and average time per hour from that hour on. */
export const apiHoursSince = (env: Env, hour: string) =>
  env.ANALYTICS_DB.prepare(
    "SELECT hour, requests, errors, CASE WHEN sampled > 0 THEN total_ms / sampled ELSE 0 END AS avg_ms FROM api_hourly WHERE hour >= ? ORDER BY hour",
  )
    .bind(hour)
    .all<{ hour: string; requests: number; errors: number; avg_ms: number }>()
    .then((r) => r.results);

/** D1 reports the file size with every answer. */
export const databaseBytes = async (db: D1Database) =>
  Number((await db.prepare("SELECT 1").run()).meta.size_after ?? 0);

// ---------------------------------------------------------------- admins (ADR 0048)

export const isAdminRow = async (env: Env, accountId: string) =>
  (await env.AUTH_DB.prepare("SELECT 1 AS x FROM admins WHERE account_id = ?").bind(accountId).first()) !==
  null;

export const accountEmail = (env: Env, id: string) =>
  env.AUTH_DB.prepare("SELECT email FROM accounts WHERE id = ?")
    .bind(id)
    .first<{ email: string }>()
    .then((row) => row?.email ?? null);

export const accountByEmail = (env: Env, email: string) =>
  env.AUTH_DB.prepare("SELECT id, email, display_name FROM accounts WHERE email = ? COLLATE NOCASE")
    .bind(email)
    .first<{ id: string; email: string; display_name: string }>();

export const adminRows = (env: Env) =>
  env.AUTH_DB.prepare(
    `SELECT a.id, a.email, a.display_name, d.created_at FROM admins d JOIN accounts a ON a.id = d.account_id
      ORDER BY d.created_at`,
  )
    .all<{ id: string; email: string; display_name: string; created_at: string }>()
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
