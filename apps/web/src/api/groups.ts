import type { Group, GroupInput, GroupMember, PostPage } from "@revo/contracts";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./client";

const G = ["groups"] as const;

export const useGroups = (q: string) =>
  useQuery({
    queryKey: [...G, "find", q],
    queryFn: () =>
      api<{ groups: Group[] }>("GET", `/groups${q ? `?q=${encodeURIComponent(q)}` : ""}`).then(
        (r) => r.groups,
      ),
  });
export const useMyGroups = () =>
  useQuery({
    queryKey: [...G, "mine"],
    queryFn: () => api<{ groups: Group[] }>("GET", "/groups/mine").then((r) => r.groups),
  });
export const useGroup = (id: string) =>
  useQuery({ queryKey: [...G, "one", id], queryFn: () => api<Group>("GET", `/groups/${id}`) });
export const useGroupMembers = (id: string, which: "active" | "pending" | "banned", enabled = true) =>
  useQuery({
    queryKey: [...G, "members", id, which],
    queryFn: () =>
      api<{ members: GroupMember[] }>("GET", `/groups/${id}/members?which=${which}`).then((r) => r.members),
    enabled,
  });
export const useGroupPosts = (id: string, enabled: boolean) =>
  useInfiniteQuery({
    queryKey: [...G, "posts", id],
    initialPageParam: "",
    queryFn: ({ pageParam }) =>
      api<PostPage>(
        "GET",
        `/groups/${id}/posts${pageParam ? `?cursor=${encodeURIComponent(pageParam)}` : ""}`,
      ),
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    enabled,
  });

function useRefresh() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: G });
}

export function useSaveGroup(id?: string) {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (input: GroupInput) =>
      id ? api<Group>("PATCH", `/groups/${id}`, input) : api<Group>("POST", "/groups", input),
    onSuccess: refresh,
  });
}

export function useGroupAction(id: string) {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: (action: "join" | "leave") => api("POST", `/groups/${id}/${action}`),
    onSuccess: refresh,
  });
}

export function useModerate(id: string) {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: ({ target, action, hours }: { target: string; action: string; hours?: number }) =>
      api("POST", `/groups/${id}/members/${target}`, { action, hours }),
    onSuccess: refresh,
  });
}
