import type { Env } from "../../env";
import type { RevoEvent } from "../../events";
import { nowIso } from "../../lib/time";

interface OutboxRow {
  id: string;
  payload: string;
}

/** The statement that records an event in the same D1 batch (transaction) as the change itself. */
export function outboxInsert(db: D1Database, event: RevoEvent): D1PreparedStatement {
  return db
    .prepare("INSERT INTO outbox (id, type, payload, created_at) VALUES (?, ?, ?, ?)")
    .bind(event.id, event.type, JSON.stringify(event), event.occurredAt);
}

/**
 * Sends unsent outbox events to the queue and marks them sent.
 * Called right after a write (fast path) and by the cron trigger (catches anything that failed).
 * A crash between send and mark means a resend; consumers ignore duplicates by event id.
 */
export async function relayOutbox(env: Env, onlyIds?: string[]): Promise<number> {
  const rows = onlyIds?.length
    ? await env.AUTH_DB.prepare(
        `SELECT id, payload FROM outbox WHERE sent_at IS NULL AND id IN (${onlyIds.map(() => "?").join(",")})`,
      )
        .bind(...onlyIds)
        .all<OutboxRow>()
    : await env.AUTH_DB.prepare(
        "SELECT id, payload FROM outbox WHERE sent_at IS NULL ORDER BY created_at LIMIT 100",
      ).all<OutboxRow>();

  if (rows.results.length === 0) return 0;

  const ids = rows.results.map((row) => row.id);
  try {
    await env.EVENTS.sendBatch(rows.results.map((row) => ({ body: JSON.parse(row.payload) as RevoEvent })));
  } catch (error) {
    await env.AUTH_DB.prepare(
      `UPDATE outbox SET attempts = attempts + 1 WHERE id IN (${ids.map(() => "?").join(",")})`,
    )
      .bind(...ids)
      .run();
    throw error;
  }
  await env.AUTH_DB.prepare(`UPDATE outbox SET sent_at = ? WHERE id IN (${ids.map(() => "?").join(",")})`)
    .bind(nowIso(), ...ids)
    .run();
  return ids.length;
}
