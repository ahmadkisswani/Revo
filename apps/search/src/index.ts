import type { SearchKind } from "@revo/contracts/events";
import { WorkerEntrypoint } from "cloudflare:workers";
import { embed, type EmbedEnv } from "./embed";
import { ftsQuery, fuse, normalize, words } from "./text";

export type Env = EmbedEnv;

/** One searchable thing, as the main Worker sends it. */
export interface SearchDoc {
  kind: SearchKind;
  id: string;
  /** Everything people may type to find it: a post's words, a person's name and bio, a listing's details. */
  text: string;
  /** Likes or followers. */
  boost: number;
  createdAt: string;
}

/** A search hit: which kind of thing, and its id. The main Worker fills in the details. */
export interface SearchHit {
  kind: SearchKind;
  id: string;
}

/** How many hits one search returns at most; pages are cut from these. */
const MAX_HITS = 100;
/** Meaning matches weaker than this are left out, so a search never fills up with unrelated posts. */
const MIN_SIMILARITY = 0.45;

const key = (kind: SearchKind, id: string) => `${kind}:${id}`;
const parse = (value: string): SearchHit => {
  const at = value.indexOf(":");
  return { kind: value.slice(0, at) as SearchKind, id: value.slice(at + 1) };
};

/**
 * The search service (ADR 0017), called over a service binding. It keeps its own copy of what
 * can be found: a word index in D1 (FTS5) and meaning vectors in Vectorize. It never reads
 * another service's database; the main Worker sends it changes through events.
 */
export default class SearchService extends WorkerEntrypoint<Env> {
  /** No public address: anything reaching this by HTTP gets a 404. */
  override fetch(): Response {
    return new Response(null, { status: 404 });
  }

  /** Adds or updates things. Empty text (a photo-only post) is removed instead: nothing to find. */
  async upsert(docs: SearchDoc[]): Promise<void> {
    const db = this.env.SEARCH_DB;
    const kept = docs.map((doc) => ({ ...doc, text: normalize(doc.text) }));
    const empty = kept.filter((doc) => !doc.text);
    const real = kept.filter((doc) => doc.text);
    await Promise.all(empty.map((doc) => this.remove(doc.kind, doc.id)));
    if (real.length === 0) return;
    await db.batch(
      real.map((doc) =>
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
    await this.embedPending(real.map((doc) => key(doc.kind, doc.id)));
  }

  async remove(kind: SearchKind, id: string): Promise<void> {
    await this.env.SEARCH_DB.prepare("DELETE FROM docs WHERE kind = ? AND id = ?").bind(kind, id).run();
    await this.env.VECTORS?.deleteByIds([key(kind, id)]);
  }

  /**
   * Finds things by words and by meaning, merged into one list (best first). Word search always
   * runs; meaning search runs when Workers AI and Vectorize are there and today's share is left.
   */
  async search(query: string, kind: SearchKind | null): Promise<SearchHit[]> {
    const match = ftsQuery(query);
    if (!match) return [];
    const [byWords, byMeaning] = await Promise.all([
      this.wordSearch(match, kind),
      this.meaningSearch(query, kind),
    ]);
    return fuse([byWords, byMeaning]).slice(0, MAX_HITS).map(parse);
  }

  /** "More like this": the closest meanings, or shared words when meaning search is off. */
  async similar(kind: SearchKind, id: string, limit = 6): Promise<SearchHit[]> {
    const self = key(kind, id);
    if (this.env.VECTORS) {
      try {
        const result = await this.env.VECTORS.queryById(self, { topK: limit + 1, filter: { kind } });
        const close = result.matches
          .filter((m) => m.id !== self && m.score >= MIN_SIMILARITY)
          .map((m) => m.id);
        if (close.length > 0) return close.slice(0, limit).map(parse);
      } catch (error) {
        console.error("similar search failed", error);
      }
    }
    const row = await this.env.SEARCH_DB.prepare("SELECT text FROM docs WHERE kind = ? AND id = ?")
      .bind(kind, id)
      .first<{ text: string }>();
    const list = words(row?.text ?? "").filter((word) => word.length > 2);
    if (list.length === 0) return [];
    // Any of its words, best matches first.
    const hits = await this.wordSearch(list.map((word) => `"${word}"`).join(" OR "), kind);
    return hits
      .filter((hit) => hit !== self)
      .slice(0, limit)
      .map(parse);
  }

  /** Gives vectors to things that are still waiting (all of them, or just these keys). */
  async embedPending(keys?: string[], limit = 50): Promise<number> {
    if (!this.env.AI || !this.env.VECTORS) return 0;
    const db = this.env.SEARCH_DB;
    const { results } = keys
      ? await db
          .prepare(
            `SELECT kind, id, text FROM docs WHERE embedded = 0 AND (kind || ':' || id) IN (${keys.map(() => "?").join(",")})`,
          )
          .bind(...keys)
          .all<{ kind: SearchKind; id: string; text: string }>()
      : await db
          .prepare("SELECT kind, id, text FROM docs WHERE embedded = 0 LIMIT ?")
          .bind(limit)
          .all<{ kind: SearchKind; id: string; text: string }>();
    if (results.length === 0) return 0;
    const vectors = await embed(
      this.env,
      results.map((row) => row.text),
      "document",
    );
    if (!vectors) return 0;
    await this.env.VECTORS.upsert(
      results.map((row, index) => ({
        id: key(row.kind, row.id),
        values: vectors[index]!,
        metadata: { kind: row.kind },
      })),
    );
    await db.batch(
      results.map((row) =>
        db.prepare("UPDATE docs SET embedded = 1 WHERE kind = ? AND id = ?").bind(row.kind, row.id),
      ),
    );
    return results.length;
  }

  /** Where the first fill of the index got to, for one kind. */
  async backfillState(kind: SearchKind): Promise<{ cursor: string | null; done: boolean }> {
    const row = await this.env.SEARCH_DB.prepare("SELECT cursor, done FROM backfill WHERE kind = ?")
      .bind(kind)
      .first<{ cursor: string | null; done: number }>();
    return { cursor: row?.cursor ?? null, done: row?.done === 1 };
  }

  async saveBackfill(kind: SearchKind, cursor: string | null, done: boolean): Promise<void> {
    await this.env.SEARCH_DB.prepare(
      `INSERT INTO backfill (kind, cursor, done) VALUES (?, ?, ?)
       ON CONFLICT (kind) DO UPDATE SET cursor = excluded.cursor, done = excluded.done`,
    )
      .bind(kind, cursor, done ? 1 : 0)
      .run();
  }

  /** Best word matches first; among equals, the more liked or followed. */
  private async wordSearch(match: string, kind: SearchKind | null): Promise<string[]> {
    const { results } = await this.env.SEARCH_DB.prepare(
      `SELECT d.kind, d.id FROM docs_fts JOIN docs d ON d.rowid = docs_fts.rowid
        WHERE docs_fts MATCH ?1 AND (?2 IS NULL OR d.kind = ?2)
        ORDER BY bm25(docs_fts) - d.boost / (d.boost + 20.0), d.created_at DESC
        LIMIT ${MAX_HITS}`,
    )
      .bind(match, kind)
      .all<{ kind: SearchKind; id: string }>();
    return results.map((row) => key(row.kind, row.id));
  }

  private async meaningSearch(query: string, kind: SearchKind | null): Promise<string[]> {
    if (!this.env.VECTORS || normalize(query).length < 3) return [];
    const vectors = await embed(this.env, [query], "query");
    if (!vectors) return [];
    try {
      const result = await this.env.VECTORS.query(vectors[0]!, {
        topK: 50,
        ...(kind ? { filter: { kind } } : {}),
      });
      return result.matches.filter((m) => m.score >= MIN_SIMILARITY).map((m) => m.id);
    } catch (error) {
      console.error("meaning search failed", error);
      return [];
    }
  }
}
