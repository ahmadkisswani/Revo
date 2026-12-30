import { describe, expect, it } from "vitest";
import { showsTabs } from "./tabs";

describe("showsTabs", () => {
  it.each([
    "/home",
    "/market",
    "/market/abc",
    "/inbox",
    "/me",
    "/settings",
    "/posts/1",
    "/groups/g1",
    "/tags/new",
    "/tags/edit",
  ])("shows the tab bar on %s", (path) => expect(showsTabs(path)).toBe(true));
  it.each([
    "/post/new",
    "/market/new",
    "/garage/new",
    "/groups/new",
    "/groups/g1/edit",
    "/posts/p1/edit",
    "/settings/profile",
    "/settings/about",
    "/chats/c1",
    "/inbox/c1",
  ])("hides the tab bar on %s (a form or a conversation)", (path) => expect(showsTabs(path)).toBe(false));
});
