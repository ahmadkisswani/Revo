import { describe, expect, it } from "vitest";
import { slidExpiry } from "../src/middleware/session";

const day = 86_400_000;

describe("how long a session lives", () => {
  it("moves 30 days ahead while it is used", () => {
    expect(slidExpiry(0, 10 * day)).toBe(40 * day);
  });

  it("never lives longer than 90 days from sign-in, even if used every day", () => {
    expect(slidExpiry(0, 80 * day)).toBe(90 * day);
    expect(slidExpiry(0, 95 * day)).toBe(90 * day);
  });
});
