import type { AiDecisionLog, ReportInput } from "@revo/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./client";

/** Reports and appeals (ADR 0031). */
export function useReport() {
  return useMutation({ mutationFn: (input: ReportInput) => api<void>("POST", "/reports", input) });
}

/** Admin: the AI's decisions, a read-only log (ADR 0067). */
export function useDecisionLog() {
  return useQuery({
    queryKey: ["admin", "reports"],
    queryFn: () => api<AiDecisionLog>("GET", "/admin/reports"),
  });
}

/** Super admin only, emergency: reverses one AI decision. */
export function useUndoDecision() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<void>("POST", `/admin/decisions/${encodeURIComponent(id)}/undo`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["admin", "reports"] }),
  });
}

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

/** Admin: runs the AI on what waits now (ADR 0067); it also runs every 5 minutes. */
export function useCheckReportsNow() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () =>
      api<{ removed: number; decided: number; appeals: number }>("POST", "/admin/reports/check"),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["admin", "reports"] }),
  });
}
