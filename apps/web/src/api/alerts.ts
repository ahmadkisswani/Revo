import type { AlertSectionPage } from "@revo/contracts";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./client";
import { useSafetyNet } from "./live";

const UNREAD_KEY = ["alerts", "unread"] as const;

/** The Alerts list, already in sections and folded rows by the server (ADR 0055). */
export function useAlerts() {
  return useInfiniteQuery({
    queryKey: ["alerts", "sections"],
    initialPageParam: "",
    queryFn: ({ pageParam }) =>
      api<AlertSectionPage>(
        "GET",
        `/alerts/sections${pageParam ? `?cursor=${encodeURIComponent(pageParam)}` : ""}`,
      ),
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  });
}

/** Drives the number on the Alerts tab. */
export function useUnreadAlerts() {
  const every = useSafetyNet(60_000);
  return useQuery({
    queryKey: UNREAD_KEY,
    queryFn: () => api<{ count: number }>("GET", "/alerts/unread"),
    refetchInterval: every,
    select: (data) => data.count,
  });
}

export function useMarkAlertsRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api<void>("POST", "/alerts/read"),
    onSuccess: () => queryClient.setQueryData(UNREAD_KEY, { count: 0 }),
  });
}
