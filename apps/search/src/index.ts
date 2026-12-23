import type { SearchKind } from "@revo/contracts/events";
import { WorkerEntrypoint } from "cloudflare:workers";
import { embed, type EmbedEnv } from "./embed";
import { blend, fadedScore } from "./taste";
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

/** Something a person enjoyed, and how much (see the weights in ADR 0023). */
export interface LearnItem {
  kind: "post" | "person";
  id: string;
  weight: number;
  /** Words for "Your interests", such as the car's make and "make model". */
  tags: string[];
}

/** A post close to someone's taste; score is the similarity, 0 to 1. */
export interface TasteMatch {
  id: string;
  score: number;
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

  /**
   * Learns from what someone did: moves their taste toward these posts and people, and adds
   * the tags to their interests. Things without a vector yet still add their tags.
   */
  async learn(accountId: string, items: LearnItem[]): Promise<void> {
    const kept = items.filter((item) => item.weight > 0).slice(0, 100);
    if (kept.length === 0) return;
    const db = this.env.SEARCH_DB;
    const now = Date.now();
    const at = new Date(now).toISOString();

    const tagWeights = new Map<string, number>();
    for (const item of kept) {
      for (const raw of item.tags) {
        const tag = normalize(raw).slice(0, 60);
        if (tag) tagWeights.set(tag, (tagWeights.get(tag) ?? 0) + item.weight);
      }
    }
    if (tagWeights.size > 0) {
      const tags = [...tagWeights.keys()];
      const { results } = await db
        .prepare(
          `SELECT tag, score, updated_at FROM taste_tags WHERE account_id = ? AND tag IN (${tags.map(() => "?").join(",")})`,
        )
        .bind(accountId, ...tags)
        .all<{ tag: string; score: number; updated_at: string }>();
      const old = new Map(results.map((row) => [row.tag, row]));
      await db.batch(
        tags.map((tag) => {
          const before = old.get(tag);
          const score = fadedScore(
            before?.score ?? 0,
            before ? Date.parse(before.updated_at) : now,
            tagWeights.get(tag)!,
            now,
          );
          return db
            .prepare(
              `INSERT INTO taste_tags (account_id, tag, score, updated_at) VALUES (?, ?, ?, ?)
               ON CONFLICT (account_id, tag) DO UPDATE SET score = excluded.score, updated_at = excluded.updated_at`,
            )
            .bind(accountId, tag, score, at);
        }),
      );
    }

    if (!this.env.VECTORS) return;
    try {
      const found = await this.env.VECTORS.getByIds(kept.map((item) => key(item.kind, item.id)));
      const values = new Map(
        found.map((vector) => [vector.id, Array.from(vector.values as ArrayLike<number>)]),
      );
      const pulls = kept.flatMap((item) => {
        const v = values.get(key(item.kind, item.id));
        return v ? [{ values: v, weight: item.weight }] : [];
      });
      if (pulls.length === 0) return;
      const taste = blend(await this.taste(accountId), pulls);
      await db
        .prepare(
          `INSERT INTO tastes (account_id, vector, updated_at) VALUES (?, ?, ?)
           ON CONFLICT (account_id) DO UPDATE SET vector = excluded.vector, updated_at = excluded.updated_at`,
        )
        .bind(accountId, JSON.stringify(taste.map((x) => Math.round(x * 1e5) / 1e5)), at)
        .run();
    } catch (error) {
      console.error("learning taste failed", error);
    }
  }

  /** Posts closest to someone's taste, best first. Empty for someone with no taste yet. */
  async forYou(accountId: string, limit = 60): Promise<TasteMatch[]> {
    return (await this.nearest(accountId, "post", limit)).map((m) => ({
      id: parse(m.id).id,
      score: m.score,
    }));
  }

  /** People whose posts and garage are closest to someone's taste. */
  async peopleLike(accountId: string, limit = 20): Promise<string[]> {
    return (await this.nearest(accountId, "person", limit + 1))
      .map((m) => parse(m.id).id)
      .filter((id) => id !== accountId)
      .slice(0, limit);
  }

  /** What Revo thinks someone likes most, strongest first (faded to today). */
  async interests(accountId: string, limit = 8): Promise<string[]> {
    const { results } = await this.env.SEARCH_DB.prepare(
      "SELECT tag, score, updated_at FROM taste_tags WHERE account_id = ? ORDER BY score DESC LIMIT 50",
    )
      .bind(accountId)
      .all<{ tag: string; score: number; updated_at: string }>();
    const now = Date.now();
    return results
      .map((row) => ({ tag: row.tag, score: fadedScore(row.score, Date.parse(row.updated_at), 0, now) }))
      .filter((row) => row.score >= 0.5)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
      .map((row) => row.tag);
  }

  /** Forgets someone's taste and interests ("Reset" on Your interests, or a deleted account). */
  async forget(accountId: string): Promise<void> {
    const db = this.env.SEARCH_DB;
    await db.batch([
      db.prepare("DELETE FROM tastes WHERE account_id = ?").bind(accountId),
      db.prepare("DELETE FROM taste_tags WHERE account_id = ?").bind(accountId),
    ]);
  }

  private async taste(accountId: string): Promise<number[] | null> {
    const row = await this.env.SEARCH_DB.prepare("SELECT vector FROM tastes WHERE account_id = ?")
      .bind(accountId)
      .first<{ vector: string }>();
    return row ? (JSON.parse(row.vector) as number[]) : null;
  }

  private async nearest(accountId: string, kind: SearchKind, limit: number) {
    if (!this.env.VECTORS) return [];
    const taste = await this.taste(accountId);
    if (!taste || taste.length === 0) return [];
    try {
      const result = await this.env.VECTORS.query(taste, { topK: Math.min(100, limit), filter: { kind } });
      return result.matches.filter((m) => m.score >= 0.3);
    } catch (error) {
      console.error("taste search failed", error);
      return [];
    }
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
