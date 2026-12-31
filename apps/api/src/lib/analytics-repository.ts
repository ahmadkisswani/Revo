import type { Env } from "../env";

/**
 * All SQL of the analytics database (ADR 0025, 0057). No rules here: `analytics.ts` decides what
 * is counted, this only reads and writes rows.
 */

export const insertActiveDay = (
  env: Env,
  row: { day: string; accountId: string; country: string; platform: string; app: string },
) =>
  env.ANALYTICS_DB.prepare(
    "INSERT OR IGNORE INTO active_days (day, account_id, country, platform, app) VALUES (?, ?, ?, ?, ?)",
  )
    .bind(row.day, row.accountId, row.country, row.platform, row.app)
    .run();

export const addApiHour = (
  env: Env,
  row: { hour: string; requests: number; errors: number; totalMs: number; sampled: number },
) =>
  env.ANALYTICS_DB.prepare(
    `INSERT INTO api_hourly (hour, requests, errors, total_ms, sampled) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (hour) DO UPDATE SET requests = requests + excluded.requests, errors = errors + excluded.errors,
         total_ms = total_ms + excluded.total_ms, sampled = sampled + excluded.sampled`,
  )
    .bind(row.hour, row.requests, row.errors, row.totalMs, row.sampled)
    .run();

/** Counts one server error by route and reason (ADR 0086). */
export const addApiError = (env: Env, row: { hour: string; route: string; message: string }) =>
  env.ANALYTICS_DB.prepare(
    `INSERT INTO api_errors (hour, route, message, n) VALUES (?, ?, ?, 1)
       ON CONFLICT (hour, route, message) DO UPDATE SET n = n + 1`,
  )
    .bind(row.hour, row.route, row.message)
    .run();

/** People active on each day since that day. */
export const activePerDayRows = (env: Env, since: string) =>
  env.ANALYTICS_DB.prepare(
    "SELECT day, COUNT(*) AS n FROM active_days WHERE day >= ? GROUP BY day ORDER BY day",
  )
    .bind(since)
    .all<{ day: string; n: number }>()
    .then((r) => r.results);

export const activeOnRow = (env: Env, day: string) =>
  env.ANALYTICS_DB.prepare("SELECT COUNT(*) AS n FROM active_days WHERE day = ?")
    .bind(day)
    .first<{ n: number }>()
    .then((row) => row?.n ?? 0);

/** Different people active from that day on. */
export const activeSinceRow = (env: Env, since: string) =>
  env.ANALYTICS_DB.prepare("SELECT COUNT(DISTINCT account_id) AS n FROM active_days WHERE day >= ?")
    .bind(since)
    .first<{ n: number }>()
    .then((row) => row?.n ?? 0);

/** The most common countries, platforms or apps among people active since that day. */
export const topActiveRows = (env: Env, column: "country" | "platform" | "app", since: string) =>
  env.ANALYTICS_DB.prepare(
    `SELECT ${column} AS name, COUNT(DISTINCT account_id) AS n FROM active_days WHERE day >= ? GROUP BY ${column} ORDER BY n DESC LIMIT 250`,
  )
    .bind(since)
    .all<{ name: string; n: number }>()
    .then((r) => r.results);

/** Requests, errors and average time per hour from that hour on. */
export const apiHourRows = (env: Env, hour: string) =>
  env.ANALYTICS_DB.prepare(
    "SELECT hour, requests, errors, CASE WHEN sampled > 0 THEN total_ms / sampled ELSE 0 END AS avg_ms FROM api_hourly WHERE hour >= ? ORDER BY hour",
  )
    .bind(hour)
    .all<{ hour: string; requests: number; errors: number; avg_ms: number }>()
    .then((r) => r.results);

/** Someone's active days, as stored ("download my data"). */
export const activeDayRowsOf = (env: Env, accountId: string) =>
  env.ANALYTICS_DB.prepare("SELECT day, country, platform, app FROM active_days WHERE account_id = ?")
    .bind(accountId)
    .all<Record<string, unknown>>()
    .then((r) => r.results);

export const deleteActiveDaysOf = (env: Env, accountId: string) =>
  env.ANALYTICS_DB.prepare("DELETE FROM active_days WHERE account_id = ?").bind(accountId).run();
