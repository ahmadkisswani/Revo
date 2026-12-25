import type { AiDecisionLog, MyStanding, ReportInput } from "@revo/contracts";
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

/** Ask for a review: of my suspension, or of one decision (a strike or warning) from my standing page. */
export function useAppeal() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { text: string; decisionId?: string }) => api<void>("POST", "/appeals", input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["appeal"] });
      void queryClient.invalidateQueries({ queryKey: ["standing"] });
    },
  });
}

/** What was decided about my content and account, and why (ADR 0067). */
export function useMyStanding() {
  return useQuery({
    queryKey: ["standing"],
    queryFn: () => api<MyStanding>("GET", "/people/me/standing"),
  });
}

/** Super admin only: answers an appeal the AI handed over. */
export function useAnswerAppeal() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: string; accept: boolean }) =>
      api<void>("POST", `/admin/appeals/${encodeURIComponent(input.id)}`, { accept: input.accept }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["admin", "reports"] }),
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
