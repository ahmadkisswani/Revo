import type { Suggestion } from "@revo/contracts";
import { CLIENT_HEADER, CLIENT_HEADER_VALUE } from "@revo/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./client";

const SUGGESTIONS_KEY = ["people", "suggestions"] as const;
const INTERESTS_KEY = ["foryou", "interests"] as const;

/** People to follow, with a reason each (ADR 0023). */
export function useSuggestions(limit = 10) {
  return useQuery({
    queryKey: [...SUGGESTIONS_KEY, limit],
    queryFn: () =>
      api<{ people: Suggestion[] }>("GET", `/people/suggestions?limit=${limit}`).then((r) => r.people),
    staleTime: 5 * 60_000,
  });
}

/** ✕ on a suggestion card: gone at once, and never suggested again. */
export function useHideSuggestion() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<void>("PUT", `/people/suggestions/${id}/hide`),
    onMutate: (id) =>
      queryClient.setQueriesData<Suggestion[]>({ queryKey: SUGGESTIONS_KEY }, (list) =>
        list?.filter((person) => person.id !== id),
      ),
  });
}

/** Follow someone from a suggestion card; the card goes away at once. */
export function useFollowSuggestion() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api("PUT", `/people/id/${id}/follow`),
    onMutate: (id) =>
      queryClient.setQueriesData<Suggestion[]>({ queryKey: SUGGESTIONS_KEY }, (list) =>
        list?.filter((person) => person.id !== id),
      ),
    onSettled: () => setTimeout(() => queryClient.invalidateQueries({ queryKey: ["posts", "feed"] }), 1500),
  });
}

/** What Revo thinks you like (only you see it). */
export function useInterests() {
  return useQuery({
    queryKey: INTERESTS_KEY,
    queryFn: () => api<{ interests: string[] }>("GET", "/foryou/interests").then((r) => r.interests),
  });
}

/** Reset: forget your interests and what you've seen; For you starts fresh. */
export function useResetInterests() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api("DELETE", "/foryou/interests"),
    onSuccess: () => {
      queryClient.setQueryData(INTERESTS_KEY, []);
      return queryClient.invalidateQueries({ queryKey: ["posts", "feed", "foryou"] });
    },
  });
}

/* ---- Time on screen ---- */

const pending = new Map<string, { ms: number; opened: boolean }>();
let timer: ReturnType<typeof setInterval> | undefined;

/** Sends what was on screen. `keepalive` lets it finish while the app is closing. */
export function flushViews() {
  if (pending.size === 0) return;
  const views = [...pending].slice(0, 100).map(([postId, v]) => ({
    postId,
    ms: Math.round(Math.min(v.ms, 600_000)),
    opened: v.opened || undefined,
  }));
  pending.clear();
  void fetch("/api/v1/foryou/views", {
    method: "POST",
    keepalive: true,
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", [CLIENT_HEADER]: CLIENT_HEADER_VALUE },
    body: JSON.stringify({ views }),
  }).catch(() => undefined);
}

function start() {
  if (timer || typeof window === "undefined") return;
  timer = setInterval(flushViews, 60_000);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushViews();
  });
}

/** Adds time on screen for a post (batched, sent once a minute or when the app is hidden). */
export function recordView(postId: string, ms: number, opened = false) {
  start();
  const old = pending.get(postId) ?? { ms: 0, opened: false };
  pending.set(postId, { ms: old.ms + ms, opened: old.opened || opened });
  if (pending.size >= 100) flushViews();
}
