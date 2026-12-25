import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The owner's rule (ADR 0052): routes are the API layer only — no SQL there. SQL lives in each
 * module's repository.ts. This test fails when a routes file runs a query itself.
 */
const MODULES = join(__dirname, "../src/modules");
const LIB = join(__dirname, "../src/lib");
const read = (...parts: string[]) => readFileSync(join(...parts), "utf8");
const exists = (...parts: string[]) => {
  try {
    readFileSync(join(...parts));
    return true;
  } catch {
    return false;
  }
};
/** Databases a file names as `env.X_DB`. */
const databasesIn = (text: string) => text.match(/env\.[A-Z]+_DB\b/g) ?? [];
/** Tables a piece of SQL names after FROM, JOIN, INTO or UPDATE. */
const tablesIn = (text: string) =>
  [...text.matchAll(/\b(?:FROM|JOIN|INTO|UPDATE)\s+([a-z_]+)\b/g)].map((m) => m[1]);

describe("layers", () => {
  const modules = readdirSync(MODULES, { withFileTypes: true }).filter((d) => d.isDirectory());

  it("keeps SQL out of routes.ts", () => {
    const offenders = modules.flatMap((m) => {
      const file = join(MODULES, m.name, "routes.ts");
      try {
        return /\.prepare\(|\.batch\(/.test(readFileSync(file, "utf8")) ? [`${m.name}/routes.ts`] : [];
      } catch {
        return [];
      }
    });
    expect(offenders).toEqual([]);
  });

  it("keeps SQL of the moved modules in their repository.ts only", () => {
    for (const name of ["admin", "chats", "garage", "groups", "market", "people", "posts"]) {
      const files = readdirSync(join(MODULES, name)).filter(
        (f) => f.endsWith(".ts") && f !== "repository.ts",
      );
      const offenders = files.filter((f) =>
        /\.prepare\(|\.batch\(/.test(readFileSync(join(MODULES, name, f), "utf8")),
      );
      expect(offenders, name).toEqual([]);
    }
  });

  it("lets a module read only its own database", () => {
    // ADR 0053: the database each module owns. A module asks another module's public functions.
    const own: Record<string, string> = { chats: "CHATS_DB", groups: "GROUPS_DB", posts: "POSTS_DB" };
    for (const [name, mine] of Object.entries(own)) {
      for (const f of readdirSync(join(MODULES, name)).filter((f) => f.endsWith(".ts"))) {
        const used = readFileSync(join(MODULES, name, f), "utf8").match(/env\.[A-Z]+_DB\b/g) ?? [];
        expect(
          used.filter((db) => db !== `env.${mine}`),
          `${name}/${f}`,
        ).toEqual([]);
      }
    }
    const people = readFileSync(join(MODULES, "people", "repository.ts"), "utf8");
    expect(people.match(/env\.(POSTS|CHATS)_DB\.prepare/g) ?? []).toEqual([]);
  });

  it("lets admin read only its own table (ADR 0057)", () => {
    // The `admins` table is the admin module's (ADR 0048); it lives in AUTH_DB. Counts and
    // account names come from the other modules' public functions.
    for (const f of readdirSync(join(MODULES, "admin")).filter((f) => f.endsWith(".ts"))) {
      const text = read(MODULES, "admin", f);
      expect(
        databasesIn(text).filter((db) => db !== "env.AUTH_DB"),
        `admin/${f}`,
      ).toEqual([]);
      expect(
        tablesIn(text).filter((t) => t !== "admins"),
        `admin/${f}`,
      ).toEqual([]);
    }
  });

  it("lets people read only its own database, the data export too (ADR 0057)", () => {
    for (const f of readdirSync(join(MODULES, "people")).filter((f) => f.endsWith(".ts"))) {
      expect(
        databasesIn(read(MODULES, "people", f)).filter((db) => db !== "env.PEOPLE_DB"),
        `people/${f}`,
      ).toEqual([]);
    }
  });

  it("keeps SQL of lib/ in its *-repository.ts files (ADR 0057)", () => {
    // retention.ts is the one exception: its nightly plan is a list of DELETE statements, one
    // place to see everything Revo removes (ADR 0028, 0057). database-size.ts asks each database
    // for its size and reads no table.
    const allowed = new Set(["retention.ts", "database-size.ts"]);
    const offenders = readdirSync(LIB)
      .filter((f) => f.endsWith(".ts") && !f.endsWith("-repository.ts") && !allowed.has(f))
      .filter((f) => /\.prepare\(|\.batch\(/.test(read(LIB, f)));
    expect(offenders).toEqual([]);
    expect(
      databasesIn(read(LIB, "analytics-repository.ts")).filter((db) => db !== "env.ANALYTICS_DB"),
    ).toEqual([]);
  });

  it("keeps SQL of the alerts Worker in its repository.ts only (ADR 0058)", () => {
    // Every .ts file under apps/alerts/src, in sub-folders too, so a new folder cannot hide SQL.
    const ALERTS = join(__dirname, "../../alerts/src");
    const files = readdirSync(ALERTS, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".ts"));
    expect(files).toContain("push.ts");
    const offenders = files
      .filter((f) => f !== "repository.ts")
      .filter((f) => /\.prepare\(|\.batch\(/.test(read(ALERTS, f)));
    expect(offenders).toEqual([]);
  });

  it("keeps SQL of the moderation Worker's reports and appeals in its repository files (ADR 0067)", () => {
    // standing.ts (strikes at posting time), check.ts and voice.ts (the daily AI count) are older and keep
    // their few queries for now; every newer file uses repository.ts or a *-repository.ts.
    const MODERATION = join(__dirname, "../../moderation/src");
    const allowed = new Set(["standing.ts", "check.ts", "voice.ts"]);
    const files = readdirSync(MODERATION, { recursive: true, encoding: "utf8" }).filter((f) =>
      f.endsWith(".ts"),
    );
    expect(files).toContain("rules.ts");
    const offenders = files
      .filter((f) => !f.endsWith("repository.ts") && !allowed.has(f))
      .filter((f) => /\.prepare\(|\.batch\(/.test(read(MODERATION, f)));
    expect(offenders).toEqual([]);
  });

  // ADR 0056 (split-auth): auth and reports follow the layers rule. These checks start once that
  // work is in (auth/actions.ts is part of it), so ADR 0056 and 0057 pass in any merge order.
  it.runIf(exists(MODULES, "auth", "actions.ts"))(
    "keeps auth SQL in auth/repository.ts, and reports with no SQL and no database",
    () => {
      for (const name of ["auth", "reports"]) {
        const files = readdirSync(join(MODULES, name)).filter(
          (f) => f.endsWith(".ts") && f !== "repository.ts",
        );
        const offenders = files.filter((f) => /\.prepare\(|\.batch\(/.test(read(MODULES, name, f)));
        expect(offenders, name).toEqual([]);
      }
      // auth uses only its own database; reports owns none and asks other modules' public functions.
      const own: Record<string, string[]> = { auth: ["env.AUTH_DB"], reports: [] };
      for (const [name, mine] of Object.entries(own)) {
        for (const f of readdirSync(join(MODULES, name)).filter((f) => f.endsWith(".ts"))) {
          expect(
            databasesIn(read(MODULES, name, f)).filter((db) => !mine.includes(db)),
            `${name}/${f}`,
          ).toEqual([]);
        }
      }
      // The session middleware asks auth/public.ts instead of reading the auth database.
      const session = read(__dirname, "../src/middleware/session.ts");
      expect(/\.prepare\(|\.batch\(|env\.[A-Z]+_DB\b/.test(session)).toBe(false);
    },
  );

  it("keeps the public links module free of databases, asking other modules only through public.ts (ADR 0073)", () => {
    for (const f of readdirSync(join(MODULES, "public")).filter((f) => f.endsWith(".ts"))) {
      const text = read(MODULES, "public", f);
      expect(/\.prepare\(|\.batch\(/.test(text), `public/${f}`).toBe(false);
      expect(databasesIn(text), `public/${f}`).toEqual([]);
      const others = [...text.matchAll(/from "\.\.\/([a-z-]+)\/([a-z-]+)"/g)].map((m) => `${m[1]}/${m[2]}`);
      expect(
        others.filter((path) => !path.endsWith("/public")),
        `public/${f}`,
      ).toEqual([]);
    }
  });
});
