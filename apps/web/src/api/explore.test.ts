import { describe, expect, it } from "vitest";
import { explorePath } from "./explore";

describe("explorePath", () => {
  it("asks for everything without a topic", () => {
    expect(explorePath("all", "")).toBe("/posts/explore");
    expect(explorePath("", "")).toBe("/posts/explore");
  });

  it("adds the topic and the cursor, safely encoded", () => {
    expect(explorePath("drift", "")).toBe("/posts/explore?topic=drift");
    expect(explorePath("track-day", "ab+c/=")).toBe("/posts/explore?topic=track-day&cursor=ab%2Bc%2F%3D");
    expect(explorePath("all", "x")).toBe("/posts/explore?cursor=x");
  });
});
