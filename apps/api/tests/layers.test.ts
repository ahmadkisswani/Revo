import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The owner's rule (ADR 0052): routes are the API layer only — no SQL there. SQL lives in each
 * module's repository.ts. This test fails when a routes file runs a query itself.
 */
const MODULES = join(__dirname, "../src/modules");

/** Still to move, in the second step of ADR 0052 (other work is open on these files). */
const NOT_YET = new Set(["groups"]);

describe("layers", () => {
  const modules = readdirSync(MODULES, { withFileTypes: true }).filter((d) => d.isDirectory());

  it("keeps SQL out of routes.ts", () => {
    const offenders = modules
      .filter((m) => !NOT_YET.has(m.name))
      .flatMap((m) => {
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
    for (const name of ["admin", "garage", "market", "people"]) {
      const files = readdirSync(join(MODULES, name)).filter(
        (f) => f.endsWith(".ts") && f !== "repository.ts",
      );
      const offenders = files.filter((f) => /\.prepare\(/.test(readFileSync(join(MODULES, name, f), "utf8")));
      expect(offenders, name).toEqual([]);
    }
  });
});
