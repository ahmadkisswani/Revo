import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The owner's rule (ADR 0052): routes are the API layer only — no SQL there. SQL lives in each
 * module's repository.ts. This test fails when a routes file runs a query itself.
 */
const MODULES = join(__dirname, "../src/modules");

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
});
