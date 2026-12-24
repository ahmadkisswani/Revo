import { describe, expect, it } from "vitest";
import { listTime } from "./time";

const now = new Date(2026, 11, 23, 20, 0); // Wed 23 Dec 2026, 20:00 local

describe("list times", () => {
  it("shows the clock today, then yesterday, a weekday, then a date", () => {
    expect(listTime(new Date(2026, 11, 23, 14, 5).toISOString(), "en", now)).toMatch(/14:05|2:05/);
    expect(listTime(new Date(2026, 11, 22, 9, 0).toISOString(), "en", now)).toBe("yesterday");
    expect(listTime(new Date(2026, 11, 19, 9, 0).toISOString(), "en", now)).toBe("Sat");
    expect(listTime(new Date(2026, 10, 2, 9, 0).toISOString(), "en", now)).toBe("Nov 2");
  });
});
