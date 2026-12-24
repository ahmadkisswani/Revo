import type { SearchKind } from "@revo/contracts/events";
import { WorkerEntrypoint } from "cloudflare:workers";
import { embed, type EmbedEnv } from "./embed";
import * as repo from "./repository";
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

/** Where the first fill of the index got to, for one kind. */
export interface BackfillState {
  cursor: string | null;
  done: boolean;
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

/** Vector ids per Vectorize delete call. */
const VECTOR_DELETE_CHUNK = 100;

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

  /**
   * Adds or updates things. Empty text (a photo-only post) is removed instead: nothing to find.
   * The empty ones go in one delete per kind, one after another, never one query each at the
   * same time: many queries at once overload D1 (P1-3).
   */
  async upsert(docs: SearchDoc[]): Promise<void> {
    const kept = docs.map((doc) => ({ ...doc, text: normalize(doc.text) }));
    const empty = kept.filter((doc) => !doc.text);
    const real = kept.filter((doc) => doc.text);
    for (const kind of new Set(empty.map((doc) => doc.kind))) {
      await this.removeMany(
        kind,
        empty.filter((doc) => doc.kind === kind).map((doc) => doc.id),
      );
    }
    if (real.length === 0) return;
    await repo.upsertDocs(this.env.SEARCH_DB, real);
    await this.embedPending(real.map((doc) => key(doc.kind, doc.id)));
  }

  async remove(kind: SearchKind, id: string): Promise<void> {
    await this.removeMany(kind, [id]);
  }

  /**
   * Removes many things of one kind (say, all posts of a deleted account): words and vectors,
   * in a few calls whatever the number. Returns how many were in the word index.
   */
  async removeMany(kind: SearchKind, ids: string[]): Promise<number> {
    const unique = [...new Set(ids)];
    if (unique.length === 0) return 0;
    const removed = await repo.deleteDocs(this.env.SEARCH_DB, kind, unique);
    if (this.env.VECTORS) {
      for (let at = 0; at < unique.length; at += VECTOR_DELETE_CHUNK) {
        await this.env.VECTORS.deleteByIds(
          unique.slice(at, at + VECTOR_DELETE_CHUNK).map((id) => key(kind, id)),
        );
      }
    }
    return removed;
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
    const text = await repo.docText(this.env.SEARCH_DB, kind, id);
    const list = words(text ?? "").filter((word) => word.length > 2);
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
      const old = new Map((await repo.tagRows(db, accountId, tags)).map((row) => [row.tag, row]));
      await repo.saveTags(
        db,
        accountId,
        tags.map((tag) => {
          const before = old.get(tag);
          const score = fadedScore(
            before?.score ?? 0,
            before ? Date.parse(before.updated_at) : now,
            tagWeights.get(tag)!,
            now,
          );
          return { tag, score };
        }),
        at,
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
      await repo.saveTaste(db, accountId, JSON.stringify(taste.map((x) => Math.round(x * 1e5) / 1e5)), at);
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
    const results = await repo.topTags(this.env.SEARCH_DB, accountId, 50);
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
    await repo.deleteTaste(this.env.SEARCH_DB, accountId);
  }

  private async taste(accountId: string): Promise<number[] | null> {
    const vector = await repo.tasteVector(this.env.SEARCH_DB, accountId);
    return vector ? (JSON.parse(vector) as number[]) : null;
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
    const results = await repo.waitingDocs(db, keys?.map(parse), limit);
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
    await repo.markEmbedded(db, results);
    return results.length;
  }

  /** Where the first fill of the index got to, for one kind. */
  async backfillState(kind: SearchKind): Promise<BackfillState> {
    return (await this.backfillStates())[kind];
  }

  /** Where the first fill got to for every kind, in one read (the cron asks every 5 minutes). */
  async backfillStates(): Promise<Record<SearchKind, BackfillState>> {
    const rows = new Map((await repo.backfillRows(this.env.SEARCH_DB)).map((row) => [row.kind, row]));
    const state = (kind: SearchKind): BackfillState => ({
      cursor: rows.get(kind)?.cursor ?? null,
      done: rows.get(kind)?.done === 1,
    });
    return { person: state("person"), post: state("post"), listing: state("listing") };
  }

  async saveBackfill(kind: SearchKind, cursor: string | null, done: boolean): Promise<void> {
    await repo.saveBackfillRow(this.env.SEARCH_DB, kind, cursor, done);
  }

  /** Best word matches first; among equals, the more liked or followed. */
  private async wordSearch(match: string, kind: SearchKind | null): Promise<string[]> {
    const results = await repo.matchDocs(this.env.SEARCH_DB, match, kind, MAX_HITS);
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
