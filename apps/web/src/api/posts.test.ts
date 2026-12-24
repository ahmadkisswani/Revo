import { QueryClient, type InfiniteData } from "@tanstack/react-query";
import type { Post, PostPage } from "@revo/contracts";
import { describe, expect, it } from "vitest";
import { patchPost } from "./posts";

const post = { id: "p1", likeCount: 0, likedByMe: false } as Post;
const pages = (): InfiniteData<PostPage> => ({
  pages: [{ items: [post], nextCursor: null }],
  pageParams: [""],
});

describe("patchPost", () => {
  it("updates the post in the feed and in a group's posts", () => {
    const client = new QueryClient();
    client.setQueryData(["posts", "feed"], pages());
    client.setQueryData(["groups", "posts", "g1"], pages());
    patchPost(client, "p1", (p) => ({ ...p, likedByMe: true, likeCount: 1 }));
    for (const key of [
      ["posts", "feed"],
      ["groups", "posts", "g1"],
    ]) {
      const item = client.getQueryData<InfiniteData<PostPage>>(key)!.pages[0]!.items[0]!;
      expect(item).toMatchObject({ likedByMe: true, likeCount: 1 });
    }
  });
});
