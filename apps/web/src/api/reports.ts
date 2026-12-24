import type { AppealItem, ReportGroup, ReportInput } from "@revo/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./client";

/** Reports and appeals (ADR 0031). */
export function useReport() {
  return useMutation({ mutationFn: (input: ReportInput) => api<void>("POST", "/reports", input) });
}

export interface ReportQueue {
  reports: (ReportGroup & { ownerName: string })[];
  appeals: (AppealItem & { name: string })[];
}

export function useReportQueue() {
  return useQuery({
    queryKey: ["admin", "reports"],
    queryFn: () => api<ReportQueue>("GET", "/admin/reports"),
  });
}

function useAdminAction<I>(path: (input: I) => string, body: (input: I) => unknown) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: I) => api<void>("POST", path(input), body(input)),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["admin", "reports"] }),
  });
}

export const useDecideReport = () =>
  useAdminAction(
    () => "/admin/reports/decide",
    (r: {
      kind: ReportGroup["kind"];
      targetId: string;
      parentId: string | null;
      action: "remove" | "dismiss";
    }) => r,
  );
export const useSuspend = () =>
  useAdminAction(
    () => "/admin/suspend",
    (s: { accountId: string; days: number }) => s,
  );
export const useDecideAppeal = () =>
  useAdminAction(
    (a: { id: string; accept: boolean }) => `/admin/appeals/${encodeURIComponent(a.id)}`,
    (a) => ({ accept: a.accept }),
  );

export function useMyAppeal(enabled: boolean) {
  return useQuery({
    queryKey: ["appeal"],
    queryFn: () => api<{ appeal: { status: string; createdAt: string } | null }>("GET", "/appeals/mine"),
    enabled,
  });
}

export function useAppeal() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (text: string) => api<void>("POST", "/appeals", { text }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["appeal"] }),
  });
}

/** Admin: runs the AI check on open reports now (ADR 0046); it also runs every 5 minutes. */
export function useCheckReportsNow() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api<{ removed: number }>("POST", "/admin/reports/check"),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["admin", "reports"] }),
  });
}
