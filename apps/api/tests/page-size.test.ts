import { describe, expect, it } from "vitest";
import { FEED_PAGE_SIZE, pageSize } from "../src/modules/posts/service";

describe("feed page size", () => {
  it("uses what the app asks for, between 3 and the full page", () => {
    expect(pageSize()).toBe(FEED_PAGE_SIZE);
    expect(pageSize(6)).toBe(6);
    expect(pageSize(1)).toBe(3);
    expect(pageSize(500)).toBe(FEED_PAGE_SIZE);
    expect(pageSize(Number.NaN)).toBe(FEED_PAGE_SIZE);
  });
});
