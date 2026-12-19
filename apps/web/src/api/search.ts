import { SEARCH_MIN_CHARS, type Post, type SearchResults, type SearchTab } from "@revo/contracts";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { api } from "./client";

/** Search results for one tab; "more" pages only on a single kind. */
export function useSearch(query: string, tab: SearchTab) {
  const q = query.trim();
  return useInfiniteQuery({
    queryKey: ["search", tab, q],
    enabled: q.length >= SEARCH_MIN_CHARS,
    initialPageParam: "",
    queryFn: ({ pageParam }) =>
      api<SearchResults>(
        "GET",
        `/search?q=${encodeURIComponent(q)}&tab=${tab}${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ""}`,
      ),
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    staleTime: 30_000,
  });
}

/** "More like this" under a post. */
export function useSimilarPosts(postId: string) {
  return useQuery({
    queryKey: ["posts", "similar", postId],
    queryFn: () => api<Post[]>("GET", `/posts/${postId}/similar`),
    staleTime: 5 * 60_000,
  });
}
