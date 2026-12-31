import type { Env } from "../env";

/** The SQL of error alerts (ADR 0086), in the analytics database. No rules here: see `health.ts`. */

/** One row per event, also when it is delivered twice or fails again after being sent again. */
export const insertFailedEvent = (
  env: Env,
  row: { id: string; type: string; payload: string; failedAt: string },
) =>
  env.ANALYTICS_DB.prepare(
    "INSERT INTO failed_events (id, type, payload, failed_at) VALUES (?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET failed_at = excluded.failed_at",
  )
    .bind(row.id, row.type, row.payload, row.failedAt)
    .run();

/** How many events of each type failed for good since then. */
export const failedEventRows = (env: Env, since: string) =>
  env.ANALYTICS_DB.prepare(
    "SELECT type, COUNT(*) AS n FROM failed_events WHERE failed_at >= ? GROUP BY type ORDER BY n DESC",
  )
    .bind(since)
    .all<{ type: string; n: number }>()
    .then((r) => r.results);

/** The most common server errors from that hour (YYYY-MM-DDTHH) on. */
export const topApiErrorRows = (env: Env, hour: string, limit: number) =>
  env.ANALYTICS_DB.prepare(
    "SELECT route, message, SUM(n) AS n FROM api_errors WHERE hour >= ? GROUP BY route, message ORDER BY SUM(n) DESC LIMIT ?",
  )
    .bind(hour, limit)
    .all<{ route: string; message: string; n: number }>()
    .then((r) => r.results);

/** The problems already emailed after that time. */
export const recentNotices = (env: Env, after: string) =>
  env.ANALYTICS_DB.prepare("SELECT problem FROM health_notices WHERE sent_at > ?")
    .bind(after)
    .all<{ problem: string }>()
    .then((r) => new Set(r.results.map((row) => row.problem)));

export const saveNotices = (env: Env, problems: string[], at: string) =>
  env.ANALYTICS_DB.batch(
    problems.map((problem) =>
      env.ANALYTICS_DB.prepare(
        "INSERT INTO health_notices (problem, sent_at) VALUES (?, ?) ON CONFLICT (problem) DO UPDATE SET sent_at = excluded.sent_at",
      ).bind(problem, at),
    ),
  );
