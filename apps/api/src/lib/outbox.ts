import type { Env } from "../env";
import type { RevoEvent } from "../events";
import { claimOutboxRows, markOutboxFailed, markOutboxSent } from "./outbox-repository";

/** Modules that publish events; each has an `outbox` table in its own database. */
export const OUTBOX_DATABASES = ["AUTH_DB", "GARAGE_DB", "POSTS_DB", "PEOPLE_DB", "MARKET_DB"] as const;
export type OutboxDatabase = (typeof OUTBOX_DATABASES)[number];

/** Events claimed per run. Small, so one slow run never holds many events. */
export const RELAY_BATCH = 25;
/** How long a claim lasts. A relay that dies mid-way releases its events after this. */
export const CLAIM_MS = 60_000;
/** After this many failed tries an event is parked: kept, but no longer retried automatically. */
export const MAX_ATTEMPTS = 10;

/** What a relay run did, for logs and tests. */
export interface RelayResult {
  sent: number;
  failed: number;
  parked: number;
}

export { outboxInsert } from "./outbox-repository";

/**
 * Sends one module's pending events to the queue.
 * Called right after a write (fast path, only that write's events) and by the cron job (everything
 * pending). Delivery is at least once: a crash between sending and marking means a resend later,
 * and consumers ignore duplicates by event id.
 */
export async function relayOutbox(
  env: Env,
  database: OutboxDatabase,
  onlyIds?: string[],
): Promise<RelayResult> {
  const db = env[database];
  const now = new Date();
  const rows = await claimOutboxRows(db, now, new Date(now.getTime() + CLAIM_MS), RELAY_BATCH, onlyIds);
  const result: RelayResult = { sent: 0, failed: 0, parked: 0 };
  if (rows.length === 0) return result;

  const markSent = (ids: string[]) => markOutboxSent(db, ids, new Date().toISOString());

  // Usual case: the whole batch goes in one call.
  try {
    await env.EVENTS.sendBatch(rows.map((row) => ({ body: JSON.parse(row.payload) as RevoEvent })));
    await markSent(rows.map((row) => row.id));
    return { ...result, sent: rows.length };
  } catch {
    // Something in the batch failed: send one by one, so a single bad event blocks nobody else.
  }

  for (const row of rows) {
    try {
      await env.EVENTS.send(JSON.parse(row.payload) as RevoEvent);
      await markSent([row.id]);
      result.sent++;
    } catch (error) {
      const parked = row.attempts >= MAX_ATTEMPTS;
      await markOutboxFailed(db, row.id, String(error).slice(0, 500), parked);
      if (parked) result.parked++;
      else result.failed++;
      console.error(
        JSON.stringify({
          level: parked ? "error" : "warn",
          message: parked ? "outbox event parked" : "outbox event not sent",
          database,
          eventId: row.id,
          type: row.type,
          attempts: row.attempts,
          error: String(error).slice(0, 200),
        }),
      );
    }
  }
  return result;
}

/**
 * The cron job: every module's outbox, independently, so one failure does not block the others.
 * After all of them ran, it fails if any database could not be relayed, so the cron shows it.
 */
export async function relayAllOutboxes(env: Env): Promise<void> {
  const results = await Promise.allSettled(OUTBOX_DATABASES.map((database) => relayOutbox(env, database)));
  const failed: string[] = [];
  results.forEach((outcome, index) => {
    if (outcome.status === "rejected") {
      const database = OUTBOX_DATABASES[index];
      failed.push(`${database} (${String(outcome.reason).slice(0, 200)})`);
      console.error(
        JSON.stringify({
          level: "error",
          message: "outbox relay failed",
          database,
          error: String(outcome.reason),
        }),
      );
    }
  });
  if (failed.length) {
    const names = failed.map((f) => f.slice(0, f.indexOf(" ")));
    // The reasons stay in the message: on "D1 DB is overloaded" the cron tries the relay once more.
    throw new Error(
      `outbox relay failed for ${failed.length} database${failed.length === 1 ? "" : "s"}: ${names.join(", ")}. ${failed.join("; ")}`,
    );
  }
}

/** Sends a module's pending events soon after the response, without waiting for it. */
export function relaySoon(
  c: { env: Env; executionCtx: { waitUntil(promise: Promise<unknown>): void } },
  database: OutboxDatabase,
): void {
  c.executionCtx.waitUntil(relayOutbox(c.env, database).catch(() => undefined));
}
