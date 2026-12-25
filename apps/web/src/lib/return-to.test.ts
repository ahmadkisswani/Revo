import { afterEach, describe, expect, it } from "vitest";
import { rememberReturn, safeReturnPath, takeReturn } from "./return-to";

afterEach(() => sessionStorage.clear());

describe("return after sign-in", () => {
  it("accepts only Revo's shared-page addresses", () => {
    expect(safeReturnPath("/posts/123e4567-e89b-12d3-a456-426614174000")).toBe(
      "/posts/123e4567-e89b-12d3-a456-426614174000",
    );
    expect(safeReturnPath("/market/abc")).toBe("/market/abc");
    expect(safeReturnPath("/people/sami_k")).toBe("/people/sami_k");
    expect(safeReturnPath("/listings/abc")).toBe("/listings/abc");
  });

  it("refuses anything that could leave Revo or go elsewhere (no open redirect)", () => {
    for (const bad of [
      "https://evil.example/posts/1",
      "//evil.example/posts/1",
      "/\\evil.example",
      "/posts/1/../../admin",
      "/admin",
      "/settings",
      "/posts/",
      "javascript:alert(1)",
      "/posts/1?x=https://evil.example",
      " /posts/1",
      null,
      undefined,
      42,
    ])
      expect(safeReturnPath(bad), String(bad)).toBeNull();
  });

  it("remembers a safe path once, and forgets it after use", () => {
    rememberReturn("/posts/abc");
    expect(takeReturn()).toBe("/posts/abc");
    expect(takeReturn()).toBeNull();
  });

  it("never remembers an unsafe path, and drops a tampered stored one", () => {
    rememberReturn("https://evil.example");
    expect(takeReturn()).toBeNull();
    sessionStorage.setItem("revo.returnTo", "//evil.example");
    expect(takeReturn()).toBeNull();
  });
});
