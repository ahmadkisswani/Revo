import { describe, expect, it } from "vitest";
import { shorten } from "../src/embed";
import { ftsQuery, fuse, normalize } from "../src/text";

describe("text normalization", () => {
  it("uses one form for case, accents and Arabic spellings", () => {
    expect(normalize("  Café  E46 ")).toBe("café e46");
    expect(normalize("سيّارة أحمد")).toBe("سياره احمد");
    expect(normalize("إطارات")).toBe(normalize("اطارات"));
  });
});

describe("word-index query", () => {
  it("needs every word and lets the last one be unfinished", () => {
    expect(ftsQuery("E46 coil")).toBe('"e46"* "coil"*');
    expect(ftsQuery("turbo upgrade kit")).toBe('"turbo" "upgrade" "kit"*');
  });

  it("drops anything the index would read as an operator", () => {
    expect(ftsQuery('turbo" OR 1=1 -- *')).toBe('"turbo" "or"* "1"* "1"*');
    expect(ftsQuery("  ***  ")).toBeNull();
  });
});

describe("merging word and meaning results", () => {
  it("ranks things found both ways highest", () => {
    expect(
      fuse([
        ["a", "b", "c"],
        ["c", "d"],
      ])[0],
    ).toBe("c");
    expect(fuse([["a"], []])).toEqual(["a"]);
  });
});

describe("shortened vectors", () => {
  it("keep 256 numbers with length 1", () => {
    const vector = shorten(Array.from({ length: 768 }, (_, i) => (i % 7) - 3));
    expect(vector).toHaveLength(256);
    expect(Math.hypot(...vector)).toBeCloseTo(1, 6);
  });
});
