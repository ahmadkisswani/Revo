import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

type Value = string | number | null;

/**
 * A small D1 stand-in over Node's SQLite with the moderation migrations applied (like
 * apps/search/tests/support/d1.ts). `failNextBatch()` makes the next batch fail the way D1 does
 * when it is overloaded, after rolling back, so tests can check that a retry is safe.
 */
export function fakeD1() {
  const sqlite = new DatabaseSync(":memory:");
  const dir = new URL("../../migrations/", import.meta.url);
  for (const file of readdirSync(dir).sort()) sqlite.exec(readFileSync(new URL(file, dir), "utf8"));
  let failBatches = 0;

  const isRead = (sql: string) => /^\s*(SELECT|WITH)\b/i.test(sql);

  class Statement {
    constructor(
      readonly sql: string,
      readonly values: Value[] = [],
    ) {}
    bind(...values: unknown[]) {
      if (values.length > 100) throw new Error("D1_ERROR: too many SQL variables");
      return new Statement(
        this.sql,
        values.map((v) => (v === undefined ? null : typeof v === "boolean" ? Number(v) : (v as Value))),
      );
    }
    raw() {
      return sqlite.prepare(this.sql);
    }
    exec() {
      if (isRead(this.sql))
        return { results: this.raw().all(...this.values), success: true, meta: { changes: 0 } };
      const out = this.raw().run(...this.values);
      return { results: [], success: true, meta: { changes: Number(out.changes) } };
    }
    async all<T>() {
      return { results: this.raw().all(...this.values) as T[], success: true };
    }
    async first<T>() {
      return (this.raw().get(...this.values) as T | undefined) ?? null;
    }
    async run() {
      return this.exec();
    }
  }

  const db = {
    prepare: (sql: string) => new Statement(sql),
    async batch(statements: Statement[]) {
      sqlite.exec("BEGIN");
      try {
        const out = statements.map((s) => s.exec());
        if (failBatches > 0) {
          failBatches--;
          throw new Error("D1_ERROR: D1 DB is overloaded. Requests queued for too long.");
        }
        sqlite.exec("COMMIT");
        return out;
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
    },
  };

  return {
    db: db as unknown as D1Database,
    sqlite,
    failNextBatch: () => {
      failBatches++;
    },
    count: (sql: string) => (sqlite.prepare(sql).get() as { n: number }).n,
  };
}

/**
 * A stand-in for OpenAI's moderation model: `flag(word, {flag: score})` makes it flag texts that
 * contain the word; `down = true` makes it fail; `broken = true` answers with no result.
 */
export function fakeModel() {
  const words = new Map<string, Record<string, number>>();
  const state = { down: false, broken: false, calls: 0 };
  const fetcher = async (_url: string, init: { body: string }) => {
    state.calls++;
    if (state.down) return new Response("down", { status: 503 });
    if (state.broken) return Response.json({});
    const input = (JSON.parse(init.body) as { input: { text?: string }[] }).input;
    const text = input.map((i) => i.text ?? "").join(" ");
    const categories: Record<string, boolean> = {};
    const scores: Record<string, number> = { harassment: 0.01, hate: 0.01 };
    for (const [word, flags] of words)
      if (text.includes(word))
        for (const [flag, score] of Object.entries(flags)) {
          scores[flag] = score;
          categories[flag] = score >= 0.5;
        }
    const flagged = Object.values(categories).some(Boolean);
    return Response.json({ results: [{ flagged, categories, category_scores: scores }] });
  };
  return {
    flag: (word: string, flags: Record<string, number>) => words.set(word, flags),
    state,
    fetcher,
  };
}
