import type { SearchKind } from "@revo/contracts/events";

/**
 * All of the search service's SQL (its own database, SEARCH_DB). No rules here: the service
 * decides what to store and when; these functions only read and write rows.
 * Long id lists go in as one JSON value (`json_each`), because D1 allows 100 values per query.
 */

/** One row of the word index, as the service writes it (text already normalized). */
export interface DocRow {
  kind: SearchKind;
  id: string;
  text: string;
  boost: number;
  createdAt: string;
}

export interface BackfillRow {
  kind: SearchKind;
  cursor: string | null;
  done: number;
}

export interface TagRow {
  tag: string;
  score: number;
  updated_at: string;
}

/** Adds or updates docs in one batch. A changed text waits for a new meaning vector. */
export async function upsertDocs(db: D1Database, docs: DocRow[]): Promise<void> {
  if (docs.length === 0) return;
  await db.batch(
    docs.map((doc) =>
      db
        .prepare(
          `INSERT INTO docs (kind, id, text, boost, created_at, embedded) VALUES (?, ?, ?, ?, ?, 0)
           ON CONFLICT (kind, id) DO UPDATE SET
             text = excluded.text, boost = excluded.boost, created_at = excluded.created_at,
             embedded = CASE WHEN docs.text = excluded.text THEN docs.embedded ELSE 0 END`,
        )
        .bind(doc.kind, doc.id, doc.text, doc.boost, doc.createdAt),
    ),
  );
}

/** Deletes docs of one kind: one statement per 100 ids, all in one batch (one trip). */
export async function deleteDocs(db: D1Database, kind: SearchKind, ids: string[]): Promise<number> {
  if (ids.length === 0) return 0;
  const chunks: string[][] = [];
  for (let at = 0; at < ids.length; at += 100) chunks.push(ids.slice(at, at + 100));
  const results = await db.batch(
    chunks.map((chunk) =>
      db
        .prepare("DELETE FROM docs WHERE kind = ?1 AND id IN (SELECT value FROM json_each(?2))")
        .bind(kind, JSON.stringify(chunk)),
    ),
  );
  return results.reduce((sum, result) => sum + (result.meta?.changes ?? 0), 0);
}

export async function docText(db: D1Database, kind: SearchKind, id: string): Promise<string | null> {
  const row = await db
    .prepare("SELECT text FROM docs WHERE kind = ? AND id = ?")
    .bind(kind, id)
    .first<{ text: string }>();
  return row?.text ?? null;
}

/** Word matches, best first; among equals, the more liked or followed. */
export async function matchDocs(
  db: D1Database,
  match: string,
  kind: SearchKind | null,
  limit: number,
): Promise<{ kind: SearchKind; id: string }[]> {
  const { results } = await db
    .prepare(
      `SELECT d.kind, d.id FROM docs_fts JOIN docs d ON d.rowid = docs_fts.rowid
        WHERE docs_fts MATCH ?1 AND (?2 IS NULL OR d.kind = ?2)
        ORDER BY bm25(docs_fts) - d.boost / (d.boost + 20.0), d.created_at DESC
        LIMIT ?3`,
    )
    .bind(match, kind, limit)
    .all<{ kind: SearchKind; id: string }>();
  return results;
}

/** Docs still waiting for a meaning vector: any of them, or only these. */
export async function waitingDocs(
  db: D1Database,
  only: { kind: SearchKind; id: string }[] | undefined,
  limit: number,
): Promise<{ kind: SearchKind; id: string; text: string }[]> {
  const { results } = only
    ? await db
        .prepare(
          `SELECT d.kind, d.id, d.text FROM json_each(?1) j
             JOIN docs d ON d.kind = json_extract(j.value, '$[0]') AND d.id = json_extract(j.value, '$[1]')
            WHERE d.embedded = 0`,
        )
        .bind(JSON.stringify(only.map((doc) => [doc.kind, doc.id])))
        .all<{ kind: SearchKind; id: string; text: string }>()
    : await db
        .prepare("SELECT kind, id, text FROM docs WHERE embedded = 0 LIMIT ?")
        .bind(limit)
        .all<{ kind: SearchKind; id: string; text: string }>();
  return results;
}

export async function markEmbedded(db: D1Database, docs: { kind: SearchKind; id: string }[]): Promise<void> {
  if (docs.length === 0) return;
  await db.batch(
    docs.map((doc) =>
      db.prepare("UPDATE docs SET embedded = 1 WHERE kind = ? AND id = ?").bind(doc.kind, doc.id),
    ),
  );
}

/** Takes `count` from a day's share; false (nothing taken) when that would go past `cap`. */
export async function takeEmbeds(db: D1Database, day: string, count: number, cap: number): Promise<boolean> {
  const row = await db
    .prepare(
      `INSERT INTO ai_usage (day, embeds) SELECT ?1, ?2 WHERE ?2 <= ?3
       ON CONFLICT (day) DO UPDATE SET embeds = embeds + ?2 WHERE embeds + ?2 <= ?3
       RETURNING embeds`,
    )
    .bind(day, count, cap)
    .first<{ embeds: number }>();
  return row !== null;
}

export async function backfillRows(db: D1Database): Promise<BackfillRow[]> {
  const { results } = await db.prepare("SELECT kind, cursor, done FROM backfill").all<BackfillRow>();
  return results;
}

export async function saveBackfillRow(
  db: D1Database,
  kind: SearchKind,
  cursor: string | null,
  done: boolean,
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO backfill (kind, cursor, done) VALUES (?, ?, ?)
       ON CONFLICT (kind) DO UPDATE SET cursor = excluded.cursor, done = excluded.done`,
    )
    .bind(kind, cursor, done ? 1 : 0)
    .run();
}

/** Someone's saved interest scores for these tags (any number of tags). */
export async function tagRows(db: D1Database, accountId: string, tags: string[]): Promise<TagRow[]> {
  if (tags.length === 0) return [];
  const { results } = await db
    .prepare(
      `SELECT tag, score, updated_at FROM taste_tags
        WHERE account_id = ?1 AND tag IN (SELECT value FROM json_each(?2))`,
    )
    .bind(accountId, JSON.stringify(tags))
    .all<TagRow>();
  return results;
}

export async function saveTags(
  db: D1Database,
  accountId: string,
  rows: { tag: string; score: number }[],
  at: string,
): Promise<void> {
  if (rows.length === 0) return;
  await db.batch(
    rows.map((row) =>
      db
        .prepare(
          `INSERT INTO taste_tags (account_id, tag, score, updated_at) VALUES (?, ?, ?, ?)
           ON CONFLICT (account_id, tag) DO UPDATE SET score = excluded.score, updated_at = excluded.updated_at`,
        )
        .bind(accountId, row.tag, row.score, at),
    ),
  );
}

export async function topTags(db: D1Database, accountId: string, limit: number): Promise<TagRow[]> {
  const { results } = await db
    .prepare("SELECT tag, score, updated_at FROM taste_tags WHERE account_id = ? ORDER BY score DESC LIMIT ?")
    .bind(accountId, limit)
    .all<TagRow>();
  return results;
}

export async function tasteVector(db: D1Database, accountId: string): Promise<string | null> {
  const row = await db
    .prepare("SELECT vector FROM tastes WHERE account_id = ?")
    .bind(accountId)
    .first<{ vector: string }>();
  return row?.vector ?? null;
}

export async function saveTaste(
  db: D1Database,
  accountId: string,
  vector: string,
  at: string,
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO tastes (account_id, vector, updated_at) VALUES (?, ?, ?)
       ON CONFLICT (account_id) DO UPDATE SET vector = excluded.vector, updated_at = excluded.updated_at`,
    )
    .bind(accountId, vector, at)
    .run();
}

/** Deletes someone's taste and interests together. */
export async function deleteTaste(db: D1Database, accountId: string): Promise<void> {
  await db.batch([
    db.prepare("DELETE FROM tastes WHERE account_id = ?").bind(accountId),
    db.prepare("DELETE FROM taste_tags WHERE account_id = ?").bind(accountId),
  ]);
}
