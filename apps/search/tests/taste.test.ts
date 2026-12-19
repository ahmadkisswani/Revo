import { describe, expect, it } from "vitest";
import { blend, fadedScore } from "../src/taste";

const length = (v: number[]) => Math.hypot(...v);

describe("taste", () => {
  it("starts from the weighted direction of what was enjoyed, at unit length", () => {
    const taste = blend(null, [
      { values: [1, 0], weight: 3 },
      { values: [0, 1], weight: 1 },
    ]);
    expect(length(taste)).toBeCloseTo(1);
    expect(taste[0]!).toBeGreaterThan(taste[1]!);
  });

  it("moves an old taste toward new things, keeping some of the old", () => {
    const taste = blend([1, 0], [{ values: [0, 1], weight: 1 }]);
    expect(length(taste)).toBeCloseTo(1);
    expect(taste[0]!).toBeGreaterThan(0.5);
    expect(taste[1]!).toBeGreaterThan(0);
    const stronger = blend([1, 0], [{ values: [0, 1], weight: 4 }]);
    expect(stronger[1]!).toBeGreaterThan(taste[1]!);
  });

  it("keeps the old taste when nothing usable is added", () => {
    expect(blend([0.6, 0.8], [])).toEqual([0.6, 0.8]);
  });

  it("halves an interest after 30 days, then adds the new weight", () => {
    const day = 86_400_000;
    expect(fadedScore(4, 0, 0, 30 * day)).toBeCloseTo(2);
    expect(fadedScore(4, 0, 3, 0)).toBeCloseTo(7);
  });
});
