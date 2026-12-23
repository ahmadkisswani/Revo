import type { Gif } from "@revo/contracts";
import { useInfiniteQuery } from "@tanstack/react-query";
import { api } from "./client";

interface GifPage {
  enabled: boolean;
  items: Gif[];
  next: number | null;
}

/** GIF search through Revo (ADR 0034); trending when q is empty. */
export function useGifs(q: string, lang: string, enabled: boolean) {
  return useInfiniteQuery({
    queryKey: ["gifs", lang, q.trim().toLowerCase()],
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      api<GifPage>(
        "GET",
        `/gifs?lang=${lang}&offset=${pageParam}${q.trim() ? `&q=${encodeURIComponent(q.trim())}` : ""}`,
      ),
    getNextPageParam: (page) => page.next ?? undefined,
    staleTime: 10 * 60_000,
    enabled,
  });
}
