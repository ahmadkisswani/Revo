import { describe, expect, it } from "vitest";
import { servedWidth } from "../src/lib/photos";

describe("which photo size is served", () => {
  it("serves the asked width when it is one we make", () => {
    expect(servedWidth("640", true)).toBe(640);
  });

  it("never serves the original upload when it can resize, so its hidden data (like GPS) stays private", () => {
    expect(servedWidth(undefined, true)).toBe(1600);
    expect(servedWidth("123", true)).toBe(1600);
  });

  it("falls back to the original only where resizing isn't available (local development)", () => {
    expect(servedWidth(undefined, false)).toBeNull();
  });
});
