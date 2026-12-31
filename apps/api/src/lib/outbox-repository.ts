import type { Env } from "../env";
import type { RevoEvent } from "../events";
import type { OutboxDatabase } from "./outbox";

/**
 * The SQL of the transactional outbox (ADR 0057). Every module that publishes events has the same
 * `outbox` table in its own database, so these take the database. No rules here: `outbox.ts`
 * decides when to claim, send, retry and park.
 */

export interface ClaimedRow {
  id: string;
  type: string;
  payload: string;
  attempts: number;
}

/** The statement that records an event in the same D1 batch (transaction) as the change itself. */
export function outboxInsert(db: D1Database, event: RevoEvent): D1PreparedStatement {
  return db
    .prepare("INSERT INTO outbox (id, type, payload, created_at) VALUES (?, ?, ?, ?)")
    .bind(event.id, event.type, JSON.stringify(event), event.occurredAt);
}

/**
 * Claims up to `limit` pending events with one atomic statement: rows already claimed by another
 * relay (lease not expired) are skipped, so two relays running at once get different events.
 */
export async function claimOutboxRows(
  db: D1Database,
  now: Date,
  claimUntil: Date,
  limit: number,
  onlyIds?: string[],
): Promise<ClaimedRow[]> {
  const only = onlyIds?.length ? `AND id IN (${onlyIds.map(() => "?").join(",")})` : "";
  const { results } = await db
    .prepare(
      `UPDATE outbox
          SET claimed_until = ?, last_attempt_at = ?, attempts = attempts + 1
        WHERE id IN (
          SELECT id FROM outbox
           WHERE status = 'pending' AND (claimed_until IS NULL OR claimed_until < ?) ${only}
           ORDER BY created_at
           LIMIT ${limit})
        RETURNING id, type, payload, attempts`,
    )
    .bind(claimUntil.toISOString(), now.toISOString(), now.toISOString(), ...(onlyIds ?? []))
    .all<ClaimedRow>();
  return results;
}

export const markOutboxSent = (db: D1Database, ids: string[], at: string) =>
  db
    .prepare(
      `UPDATE outbox SET status = 'sent', sent_at = ?, claimed_until = NULL, last_error = NULL
        WHERE id IN (${ids.map(() => "?").join(",")})`,
    )
    .bind(at, ...ids)
    .run();

/** Releases a claim after a failed send; `park` stops automatic retries. */
export const markOutboxFailed = (db: D1Database, id: string, error: string, park: boolean) =>
  db
    .prepare(
      `UPDATE outbox SET claimed_until = NULL, last_error = ?, status = CASE WHEN ? THEN 'parked' ELSE status END
        WHERE id = ?`,
    )
    .bind(error, park ? 1 : 0, id)
    .run();

/** How many events were given up on (parked) since then. */
export const parkedSince = async (env: Env, database: OutboxDatabase, since: string) =>
  (
    await env[database]
      .prepare("SELECT COUNT(*) AS n FROM outbox WHERE status = 'parked' AND last_attempt_at >= ?")
      .bind(since)
      .first<{ n: number }>()
  )?.n ?? 0;
