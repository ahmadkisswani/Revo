import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { takeEmbeds } from "../src/repository";
import { fakeD1 } from "./support/d1";

describe("repository layer", () => {
  it("is the only file of the search service with SQL", () => {
    const dir = new URL("../src/", import.meta.url);
    const withSql = readdirSync(dir)
      .filter((file) => file.endsWith(".ts"))
      .filter((file) =>
        /\.prepare\(|\bSELECT\b|\bINSERT INTO\b|\bDELETE FROM\b/.test(
          readFileSync(new URL(file, dir), "utf8"),
        ),
      );
    expect(withSql).toEqual(["repository.ts"]);
  });

  it("stops giving embeddings when the day's share is used up", async () => {
    const { db } = fakeD1();
    expect(await takeEmbeds(db, "2026-12-24", 40, 50)).toBe(true);
    expect(await takeEmbeds(db, "2026-12-24", 20, 50)).toBe(false);
    expect(await takeEmbeds(db, "2026-12-24", 10, 50)).toBe(true);
    expect(await takeEmbeds(db, "2026-12-25", 50, 50)).toBe(true);
  });
});
