import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

/** D1's limit on bound values in one query; the fake fails past it, as D1 does. */
export const MAX_BOUND = 100;

type Value = string | number | null;

/**
 * A small D1 stand-in over Node's SQLite, with the search service's migrations applied.
 * It counts calls, so tests can check how many trips a method makes to the database.
 */
export function fakeD1() {
  const sqlite = new DatabaseSync(":memory:");
  const dir = new URL("../../migrations/", import.meta.url);
  for (const file of readdirSync(dir).sort()) sqlite.exec(readFileSync(new URL(file, dir), "utf8"));

  const calls = { queries: 0, batches: 0, active: 0, mostAtOnce: 0, sql: [] as string[] };

  class Statement {
    constructor(
      readonly sql: string,
      readonly values: Value[] = [],
    ) {}
    bind(...values: unknown[]) {
      if (values.length > MAX_BOUND) throw new Error("D1_ERROR: too many SQL variables");
      return new Statement(
        this.sql,
        values.map((v) => (v === undefined ? null : (v as Value))),
      );
    }
    private exec<T>(fn: () => T): Promise<T> {
      calls.queries++;
      calls.sql.push(this.sql);
      calls.active++;
      calls.mostAtOnce = Math.max(calls.mostAtOnce, calls.active);
      // Let other promises run, so queries started together are seen as at the same time.
      return new Promise((resolve, reject) =>
        setTimeout(() => {
          calls.active--;
          try {
            resolve(fn());
          } catch (error) {
            reject(error);
          }
        }, 0),
      );
    }
    raw() {
      return sqlite.prepare(this.sql);
    }
    all<T>() {
      return this.exec(() => ({ results: this.raw().all(...this.values) as T[], success: true }));
    }
    first<T>() {
      return this.exec(() => (this.raw().get(...this.values) as T | undefined) ?? null);
    }
    run() {
      return this.exec(() => {
        const out = this.raw().run(...this.values);
        return { success: true, meta: { changes: Number(out.changes) } };
      });
    }
  }

  const db = {
    prepare: (sql: string) => new Statement(sql),
    async batch(statements: Statement[]) {
      calls.batches++;
      calls.active++;
      calls.mostAtOnce = Math.max(calls.mostAtOnce, calls.active);
      await new Promise((resolve) => setTimeout(resolve, 0));
      calls.active--;
      sqlite.exec("BEGIN");
      try {
        const out = statements.map((s) => {
          calls.sql.push(s.sql);
          const r = s.raw().run(...s.values);
          return { success: true, meta: { changes: Number(r.changes) } };
        });
        sqlite.exec("COMMIT");
        return out;
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
    },
  };

  return { db: db as unknown as D1Database, sqlite, calls };
}

/** A Vectorize stand-in that remembers what was stored and each delete call. */
export function fakeVectors() {
  const stored = new Map<string, { id: string; values: number[]; metadata?: Record<string, unknown> }>();
  const deletes: string[][] = [];
  const vectors = {
    async upsert(list: { id: string; values: number[]; metadata?: Record<string, unknown> }[]) {
      for (const v of list) stored.set(v.id, v);
      return { mutationId: "m" };
    },
    async deleteByIds(ids: string[]) {
      if (ids.length > 1000) throw new Error("too many ids");
      deletes.push([...ids]);
      for (const id of ids) stored.delete(id);
      return { mutationId: "m" };
    },
    async getByIds(ids: string[]) {
      return ids.flatMap((id) => (stored.has(id) ? [stored.get(id)!] : []));
    },
  };
  return { vectors: vectors as unknown as Vectorize, stored, deletes };
}

/** A Workers AI stand-in: the same small vector for every text. */
export const fakeAI = {
  async run(_model: string, input: { text: string[] }) {
    return { data: input.text.map(() => [1, 0, 0]) };
  },
} as unknown as Ai;
