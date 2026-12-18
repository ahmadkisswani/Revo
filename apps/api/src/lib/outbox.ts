import type { Env } from "../env";
import type { RevoEvent } from "../events";
import { nowIso } from "./time";

interface OutboxRow {
  id: string;
  payload: string;
}

/** Modules that publish events; each has an `outbox` table in its own database. */
export const OUTBOX_DATABASES = ["AUTH_DB", "GARAGE_DB"] as const;
export type OutboxDatabase = (typeof OUTBOX_DATABASES)[number];

/** The statement that records an event in the same D1 batch (transaction) as the change itself. */
export function outboxInsert(db: D1Database, event: RevoEvent): D1PreparedStatement {
  return db
    .prepare("INSERT INTO outbox (id, type, payload, created_at) VALUES (?, ?, ?, ?)")
    .bind(event.id, event.type, JSON.stringify(event), event.occurredAt);
}

/**
 * Sends unsent outbox events of one module to the queue and marks them sent.
 * Called right after a write (fast path) and by the cron trigger (catches anything that failed).
 * A crash between send and mark means a resend; consumers ignore duplicates by event id.
 */
export async function relayOutbox(env: Env, database: OutboxDatabase, onlyIds?: string[]): Promise<number> {
  const db = env[database];
  const placeholders = (ids: string[]) => ids.map(() => "?").join(",");
  const rows = onlyIds?.length
    ? await db
        .prepare(`SELECT id, payload FROM outbox WHERE sent_at IS NULL AND id IN (${placeholders(onlyIds)})`)
        .bind(...onlyIds)
        .all<OutboxRow>()
    : await db
        .prepare("SELECT id, payload FROM outbox WHERE sent_at IS NULL ORDER BY created_at LIMIT 100")
        .all<OutboxRow>();

  if (rows.results.length === 0) return 0;

  const ids = rows.results.map((row) => row.id);
  try {
    await env.EVENTS.sendBatch(rows.results.map((row) => ({ body: JSON.parse(row.payload) as RevoEvent })));
  } catch (error) {
    await db
      .prepare(`UPDATE outbox SET attempts = attempts + 1 WHERE id IN (${placeholders(ids)})`)
      .bind(...ids)
      .run();
    throw error;
  }
  await db
    .prepare(`UPDATE outbox SET sent_at = ? WHERE id IN (${placeholders(ids)})`)
    .bind(nowIso(), ...ids)
    .run();
  return ids.length;
}

/** The cron job: every module's outbox, independently, so one failure does not block the others. */
export async function relayAllOutboxes(env: Env): Promise<void> {
  const results = await Promise.allSettled(OUTBOX_DATABASES.map((database) => relayOutbox(env, database)));
  results.forEach((result, index) => {
    if (result.status === "rejected") {
      console.error(
        JSON.stringify({
          level: "error",
          message: "outbox relay failed",
          database: OUTBOX_DATABASES[index],
          error: String(result.reason),
        }),
      );
    }
  });
}
