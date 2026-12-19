import type { Env } from "../env";
import type { RevoEvent } from "../events";

/** Modules that publish events; each has an `outbox` table in its own database. */
export const OUTBOX_DATABASES = ["AUTH_DB", "GARAGE_DB", "POSTS_DB", "PEOPLE_DB", "MARKET_DB"] as const;
export type OutboxDatabase = (typeof OUTBOX_DATABASES)[number];

/** Events claimed per run. Small, so one slow run never holds many events. */
export const RELAY_BATCH = 25;
/** How long a claim lasts. A relay that dies mid-way releases its events after this. */
export const CLAIM_MS = 60_000;
/** After this many failed tries an event is parked: kept, but no longer retried automatically. */
export const MAX_ATTEMPTS = 10;

interface ClaimedRow {
  id: string;
  type: string;
  payload: string;
  attempts: number;
}

/** What a relay run did, for logs and tests. */
export interface RelayResult {
  sent: number;
  failed: number;
  parked: number;
}

/** The statement that records an event in the same D1 batch (transaction) as the change itself. */
export function outboxInsert(db: D1Database, event: RevoEvent): D1PreparedStatement {
  return db
    .prepare("INSERT INTO outbox (id, type, payload, created_at) VALUES (?, ?, ?, ?)")
    .bind(event.id, event.type, JSON.stringify(event), event.occurredAt);
}

/**
 * Claims pending events with one atomic statement: rows already claimed by another relay (lease not
 * expired) are skipped, so two relays running at once get different events.
 */
async function claim(db: D1Database, now: Date, onlyIds?: string[]): Promise<ClaimedRow[]> {
  const only = onlyIds?.length ? `AND id IN (${onlyIds.map(() => "?").join(",")})` : "";
  const { results } = await db
    .prepare(
      `UPDATE outbox
          SET claimed_until = ?, last_attempt_at = ?, attempts = attempts + 1
        WHERE id IN (
          SELECT id FROM outbox
           WHERE status = 'pending' AND (claimed_until IS NULL OR claimed_until < ?) ${only}
           ORDER BY created_at
           LIMIT ${RELAY_BATCH})
        RETURNING id, type, payload, attempts`,
    )
    .bind(
      new Date(now.getTime() + CLAIM_MS).toISOString(),
      now.toISOString(),
      now.toISOString(),
      ...(onlyIds ?? []),
    )
    .all<ClaimedRow>();
  return results;
}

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
  const rows = await claim(db, now, onlyIds);
  const result: RelayResult = { sent: 0, failed: 0, parked: 0 };
  if (rows.length === 0) return result;

  const markSent = (ids: string[]) =>
    db
      .prepare(
        `UPDATE outbox SET status = 'sent', sent_at = ?, claimed_until = NULL, last_error = NULL
          WHERE id IN (${ids.map(() => "?").join(",")})`,
      )
      .bind(new Date().toISOString(), ...ids)
      .run();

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
      await db
        .prepare(
          `UPDATE outbox SET claimed_until = NULL, last_error = ?, status = CASE WHEN ? THEN 'parked' ELSE status END
            WHERE id = ?`,
        )
        .bind(String(error).slice(0, 500), parked ? 1 : 0, row.id)
        .run();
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

/** The cron job: every module's outbox, independently, so one failure does not block the others. */
export async function relayAllOutboxes(env: Env): Promise<void> {
  const results = await Promise.allSettled(OUTBOX_DATABASES.map((database) => relayOutbox(env, database)));
  results.forEach((outcome, index) => {
    if (outcome.status === "rejected") {
      console.error(
        JSON.stringify({
          level: "error",
          message: "outbox relay failed",
          database: OUTBOX_DATABASES[index],
          error: String(outcome.reason),
        }),
      );
    }
  });
}

/** Sends a module's pending events soon after the response, without waiting for it. */
export function relaySoon(
  c: { env: Env; executionCtx: { waitUntil(promise: Promise<unknown>): void } },
  database: OutboxDatabase,
): void {
  c.executionCtx.waitUntil(relayOutbox(c.env, database).catch(() => undefined));
}
