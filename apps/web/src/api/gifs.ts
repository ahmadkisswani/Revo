import type { Gif } from "@revo/contracts";
import { useInfiniteQuery } from "@tanstack/react-query";
import { api } from "./client";

interface GifPage {
  enabled: boolean;
  items: Gif[];
  next: number | null;
}

/** GIF search through Revo (ADR 0034); trending when q is empty. */
export function useGifs(q: string, lang: string, enabled: boolean, type: "gifs" | "stickers" = "gifs") {
  return useInfiniteQuery({
    queryKey: ["gifs", type, lang, q.trim().toLowerCase()],
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      api<GifPage>(
        "GET",
        `/gifs?type=${type}&lang=${lang}&offset=${pageParam}${q.trim() ? `&q=${encodeURIComponent(q.trim())}` : ""}`,
      ),
    getNextPageParam: (page) => page.next ?? undefined,
    staleTime: 10 * 60_000,
    enabled,
  });
}
