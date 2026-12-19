import type { AlertPage } from "@revo/contracts";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./client";
import { useSafetyNet } from "./live";

const UNREAD_KEY = ["alerts", "unread"] as const;

export function useAlerts() {
  return useInfiniteQuery({
    queryKey: ["alerts", "list"],
    initialPageParam: "",
    queryFn: ({ pageParam }) =>
      api<AlertPage>("GET", `/alerts${pageParam ? `?cursor=${encodeURIComponent(pageParam)}` : ""}`),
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
