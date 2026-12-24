import type { ExplorePage, ExploreTopic } from "@revo/contracts";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { api } from "./client";

/** The address of one Explore page (ADR 0050): "all" needs no topic. */
export function explorePath(topic: string, cursor: string): string {
  const params = new URLSearchParams();
  if (topic && topic !== "all") params.set("topic", topic);
  if (cursor) params.set("cursor", cursor);
  const query = params.toString();
  return `/posts/explore${query ? `?${query}` : ""}`;
}

/** Explore's topic chips, as the server defines them; they rarely change. */
export function useExploreTopics() {
  return useQuery({
    queryKey: ["posts", "explore", "topics"],
    queryFn: () => api<{ topics: ExploreTopic[] }>("GET", "/posts/explore/topics"),
    staleTime: 60 * 60_000,
  });
}

/** Popular photo posts for a topic, best first, page by page. */
export function useExplore(topic: string) {
  return useInfiniteQuery({
    queryKey: ["posts", "explore", topic],
    initialPageParam: "",
    queryFn: ({ pageParam }) => api<ExplorePage>("GET", explorePath(topic, pageParam)),
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    staleTime: 2 * 60_000,
  });
}
