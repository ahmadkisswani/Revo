import type { Env } from "../env";
import { OUTBOX_DATABASES } from "./outbox";

type DbName = (typeof OUTBOX_DATABASES)[number] | "ANALYTICS_DB";
export interface Cleanup {
  db: DbName;
  what: string;
  /** Deletes at most BATCH rows older than the cutoff (bound as ?1). */
  sql: string;
  cutoff: string;
}

/** Rows deleted per table per night, so one run never holds a database for long. */
export const BATCH = 5000;
const DAY = 86_400_000;
const before = (now: number, days: number) => new Date(now - days * DAY).toISOString();
const upTo = (table: string, where: string) =>
  `DELETE FROM ${table} WHERE rowid IN (SELECT rowid FROM ${table} WHERE ${where} LIMIT ${BATCH})`;

/**
 * What the nightly clean-up removes (ADR 0028). Only data nobody needs any more: delivered
 * events, old dedupe marks, dead sessions and codes, old "seen" marks and old health counters.
 * Posts, comments, messages, listings and accounts are never touched here.
 */
export function retentionPlan(now: number): Cleanup[] {
  return [
    ...OUTBOX_DATABASES.map((db) => ({
      db,
      what: "delivered events (7 days)",
      sql: upTo("outbox", "status = 'sent' AND sent_at < ?1"),
      cutoff: before(now, 7),
    })),
    ...(["POSTS_DB", "PEOPLE_DB"] as const).map((db) => ({
      db,
      what: "event dedupe marks (30 days)",
      sql: upTo("processed_events", "processed_at < ?1"),
      cutoff: before(now, 30),
    })),
    {
      db: "AUTH_DB",
      what: "run-out phone tokens (ADR 0074)",
      sql: upTo("session_tokens", "expires_at < ?1"),
      cutoff: before(now, 1),
    },
    {
      db: "AUTH_DB",
      what: "ended sessions (30 days after)",
      sql: upTo("sessions", "(revoked_at IS NOT NULL AND revoked_at < ?1) OR expires_at < ?1"),
      cutoff: before(now, 30),
    },
    {
      db: "AUTH_DB",
      what: "expired email codes",
      sql: upTo("email_codes", "expires_at < ?1"),
      cutoff: before(now, 1),
    },
    {
      db: "PEOPLE_DB",
      what: "expired car notes",
      sql: upTo("notes", "expires_at < ?1"),
      cutoff: before(now, 0),
    },
    {
      db: "POSTS_DB",
      what: "seen-post marks (90 days)",
      sql: upTo("post_views", "seen_at < ?1"),
      cutoff: before(now, 90),
    },
    {
      db: "ANALYTICS_DB",
      what: "health counters (60 days)",
      sql: upTo("api_hourly", "hour < ?1"),
      cutoff: before(now, 60).slice(0, 13),
    },
    {
      db: "ANALYTICS_DB",
      what: "server error reasons (14 days, ADR 0086)",
      sql: upTo("api_errors", "hour < ?1"),
      cutoff: before(now, 14).slice(0, 13),
    },
    {
      db: "ANALYTICS_DB",
      what: "failed events (14 days, ADR 0086)",
      sql: upTo("failed_events", "failed_at < ?1"),
      cutoff: before(now, 14),
    },
    {
      db: "ANALYTICS_DB",
      what: "alert email marks (14 days, ADR 0086)",
      sql: upTo("health_notices", "sent_at < ?1"),
      cutoff: before(now, 14),
    },
    {
      db: "ANALYTICS_DB",
      what: "daily activity (400 days)",
      sql: upTo("active_days", "day < ?1"),
      cutoff: before(now, 400).slice(0, 10),
    },
  ];
}

/** Runs the plan; one failure doesn't stop the rest. Logs how many rows went. */
export async function runRetention(env: Env, now = Date.now()): Promise<void> {
  for (const step of retentionPlan(now)) {
    try {
      const result = await env[step.db].prepare(step.sql).bind(step.cutoff).run();
      if (result.meta.changes) {
        console.log(
          JSON.stringify({
            level: "info",
            message: "cleanup",
            db: step.db,
            what: step.what,
            rows: result.meta.changes,
          }),
        );
      }
    } catch (error) {
      console.error(
        JSON.stringify({
          level: "error",
          message: "cleanup failed",
          db: step.db,
          what: step.what,
          error: String(error),
        }),
      );
    }
  }
}

/** Once a night: the 5-minute cron run that starts between 02:00 and 02:05 UTC. */
export const isNightlyRun = (scheduledTime: number) => {
  const at = new Date(scheduledTime);
  return at.getUTCHours() === 2 && at.getUTCMinutes() < 5;
};
