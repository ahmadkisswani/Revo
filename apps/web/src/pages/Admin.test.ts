import { describe, expect, it } from "vitest";
import { topAndOther, weekChange } from "./Admin";

const day = (ago: number) => new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10);

describe("dashboard maths", () => {
  it("keeps the top five and folds the rest into Other", () => {
    const rows = Array.from({ length: 9 }, (_, i) => ({ name: `C${i}`, n: 10 - i }));
    const { top, other } = topAndOther(rows, 5);
    expect(top.map((r) => r.name)).toEqual(["C0", "C1", "C2", "C3", "C4"]);
    expect(other).toEqual({ count: 4, n: 5 + 4 + 3 + 2 });
  });
  it("doesn't make an Other row for just one more", () => {
    const rows = Array.from({ length: 6 }, (_, i) => ({ name: `C${i}`, n: 1 }));
    expect(topAndOther(rows, 5).other).toBeNull();
  });
  it("compares the last 7 days with the 7 before", () => {
    const counts = [
      ...Array.from({ length: 7 }, (_, i) => ({ day: day(i), n: 3 })),
      ...Array.from({ length: 7 }, (_, i) => ({ day: day(i + 7), n: 2 })),
    ];
    expect(weekChange(counts)).toBe(50);
    expect(weekChange([{ day: day(0), n: 5 }])).toBeNull();
  });
});
