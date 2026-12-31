import { describe, expect, it } from "vitest";
import { problems } from "../../../scripts/migration-guard.mjs";
import { decideSecret, readProductionConfig } from "../../../scripts/release-secret.mjs";
import { BASE } from "./helpers";

// "Release to production" (ADR 0085): the migration guard, the first-release secret rule and
// the health answer that proves which commit runs.
describe("migration guard: migrations may only add", () => {
  const ok = [
    "CREATE TABLE a (id TEXT PRIMARY KEY, note TEXT DEFAULT 'drop me');",
    "ALTER TABLE a ADD COLUMN b TEXT; CREATE INDEX idx_a ON a (b);",
    "-- DROP TABLE a\nCREATE TABLE c (id TEXT);",
    "/* DROP TABLE a; DELETE FROM a; */ CREATE TABLE d (id TEXT);",
    "DELETE FROM a WHERE id = 'x'; UPDATE a SET b = 'y' WHERE id = 'x';",
    "INSERT INTO a (id, note) VALUES ('1', 'it''s; DROP TABLE a');",
    "CREATE TABLE e (id TEXT, a_id TEXT REFERENCES a(id) ON DELETE CASCADE ON UPDATE CASCADE);",
    "CREATE TRIGGER t AFTER DELETE ON a BEGIN DELETE FROM e WHERE a_id = old.id; END;",
    "CREATE TRIGGER u AFTER UPDATE OF b ON a BEGIN UPDATE e SET id = new.id WHERE a_id = old.id; END;",
    "INSERT INTO a (id) VALUES ('1') ON CONFLICT (id) DO UPDATE SET b = excluded.b;",
    'CREATE TABLE "drop" (id TEXT);',
  ];
  for (const sql of ok) it(`allows: ${sql.slice(0, 60)}`, () => expect(problems(sql)).toEqual([]));

  const bad = [
    "-- don't worry\nDROP TABLE users;\nSELECT 'x';",
    "/* it's fine */ DROP TABLE users;",
    "drop table users;",
    "DrOp InDeX idx_a;",
    "CREATE TABLE x (id TEXT); ALTER TABLE a DROP COLUMN b;",
    "ALTER TABLE a RENAME TO b;",
    "ALTER TABLE a RENAME COLUMN b TO c;",
    "TRUNCATE a;",
    "DELETE FROM a;",
    "delete from a -- where id = 1\n;",
    "DELETE FROM a; SELECT 1 WHERE 1;",
    "UPDATE a SET b = NULL;",
    "update a set b = 'where';",
    "INSERT OR REPLACE INTO a (id) VALUES ('1');",
    "REPLACE INTO a (id) VALUES ('1');",
    "CREATE TABLE f (id TEXT UNIQUE ON CONFLICT REPLACE);",
    "CREATE TABLE g (id TEXT); /* x */ DROP/* y */TABLE a;",
  ];
  for (const sql of bad)
    it(`blocks: ${sql.replace(/\n/g, " ").slice(0, 60)}`, () =>
      expect(problems(sql).length).toBeGreaterThan(0));
});

describe("first-release secrets: made only when nothing can depend on them", () => {
  const config = `{
    // comment
    "name": "revo-dev",
    "env": { "production": { "name": "revo", "d1_databases": [
      { "binding": "AUTH_DB", "database_name": "revo-auth", "database_id": "db-1" } ] } }
  }`;
  const cfg = readProductionConfig(config, "AUTH_DB");
  const base = { accountId: "acc", token: "t", worker: cfg.worker, databaseId: cfg.databaseId };
  const ask = { secret: "PASSWORD_PEPPER", tables: ["accounts"] };

  type Answer = { status: number; body: unknown };
  function fakeFetch(answers: Record<string, Answer | Answer[]>) {
    const calls: string[] = [];
    const fn = async (url: string, init?: { body?: string }) => {
      const key = url.includes("/secrets") ? "secrets" : (JSON.parse(init?.body ?? "{}").sql as string);
      calls.push(key);
      const a = answers[key];
      if (!a) throw new Error(`unexpected ${key}`);
      const one = Array.isArray(a) ? a.shift()! : a;
      return { status: one.status, json: async () => one.body };
    };
    return { fn, calls };
  }
  const exists = "SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = ?";
  const count = "SELECT COUNT(*) AS n FROM accounts";
  const d1 = (n: number) => ({
    status: 200,
    body: { success: true, result: [{ success: true, results: [{ n }] }] },
  });
  const absent = { status: 404, body: { success: false, errors: [{ code: 10007, message: "not found" }] } };

  it("reads the production Worker name and database id from wrangler.jsonc", () => {
    expect(cfg).toEqual({ worker: "revo", databaseId: "db-1" });
  });

  it("keeps a secret that is there", async () => {
    const f = fakeFetch({
      secrets: { status: 200, body: { success: true, result: [{ name: "PASSWORD_PEPPER" }] } },
    });
    expect(await decideSecret({ ...base, ...ask, fetch: f.fn })).toBe("present");
  });

  it("creates it for a new Worker (code 10007) with an empty or missing table", async () => {
    let f = fakeFetch({ secrets: absent, [exists]: d1(0) });
    expect(await decideSecret({ ...base, ...ask, fetch: f.fn })).toBe("create");
    f = fakeFetch({ secrets: absent, [exists]: d1(1), [count]: d1(0) });
    expect(await decideSecret({ ...base, ...ask, fetch: f.fn })).toBe("create");
  });

  it("stops when people already exist (a renamed Worker must get its old secret back)", async () => {
    const f = fakeFetch({ secrets: absent, [exists]: d1(1), [count]: d1(3) });
    await expect(decideSecret({ ...base, ...ask, fetch: f.fn })).rejects.toThrow(/existing data found/);
  });

  it("stops on any other error: other codes, a failed query, a bad answer", async () => {
    const other = {
      status: 403,
      body: { success: false, errors: [{ code: 10000, message: "Authentication error" }] },
    };
    for (const answers of [
      { secrets: other },
      { secrets: { status: 404, body: { success: false, errors: [{ code: 7003, message: "not found" }] } } },
      { secrets: { status: 500, body: "oops" } },
      { secrets: absent, [exists]: { status: 500, body: { success: false, errors: [{ code: 7500 }] } } },
      { secrets: absent, [exists]: { status: 200, body: { success: true, result: [] } } },
    ]) {
      const f = fakeFetch(answers as Record<string, Answer>);
      await expect(decideSecret({ ...base, ...ask, fetch: f.fn })).rejects.toThrow();
    }
  });

  it("checks the data even when the Worker exists but the secret is missing", async () => {
    const f = fakeFetch({
      secrets: { status: 200, body: { success: true, result: [] } },
      [exists]: d1(1),
      [count]: d1(2),
    });
    await expect(decideSecret({ ...base, ...ask, fetch: f.fn })).rejects.toThrow(/existing data found/);
  });

  it("refuses a table name that is not a plain name", async () => {
    const f = fakeFetch({});
    await expect(decideSecret({ ...base, secret: "X", tables: ["a; DROP"], fetch: f.fn })).rejects.toThrow();
    expect(f.calls).toEqual([]);
  });
});

describe("health answers which commit runs", () => {
  it("has a version field (the commit set at deploy, null locally)", async () => {
    const body = (await (await fetch(`${BASE}/health`)).json()) as Record<string, unknown>;
    expect(body.status).toBe("ok");
    expect(body).toHaveProperty("version", null);
  });
});
