import { useI18n } from "../i18n";
import type {
  ChatMessage,
  ChatSummary,
  ChatThread,
  ShareInput,
  ShareResult,
  ShareTargets,
} from "@revo/contracts";
import { CLIENT_HEADER, CLIENT_HEADER_VALUE, type ApiProblem } from "@revo/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiRequestError, api } from "./client";
import { useSafetyNet } from "./live";

const CHATS = ["chats"] as const;

/** Your chats, or the requests waiting for your answer (ADR 0029). */
/** Someone whose account was deleted (or waits to be) comes back with no name (ADR 0043). */
function useNamed() {
  const { t } = useI18n();
  return (chat: ChatSummary): ChatSummary =>
    chat.with.name
      ? chat
      : { ...chat, with: { ...chat.with, name: t("chat.deletedAccount"), avatarUrl: null } };
}

export function useChats(box: "inbox" | "requests") {
  const every = useSafetyNet(60_000);
  const named = useNamed();
  return useQuery({
    queryKey: [...CHATS, "list", box],
    queryFn: () => api<{ chats: ChatSummary[] }>("GET", `/chats?box=${box}`).then((r) => r.chats),
    select: (chats) => chats.map(named),
    refetchInterval: every,
  });
}

export function useChatUnread() {
  const every = useSafetyNet(60_000);
  return useQuery({
    queryKey: [...CHATS, "unread"],
    queryFn: () => api<{ count: number; requests: number }>("GET", "/chats/unread"),
    refetchInterval: every,
  });
}

export function useChat(id: string) {
  const every = useSafetyNet(20_000);
  const named = useNamed();
  return useQuery({
    queryKey: [...CHATS, "thread", id],
    queryFn: () => api<ChatThread>("GET", `/chats/${id}`),
    select: (thread) => ({ ...thread, chat: named(thread.chat) }),
    refetchInterval: every,
  });
}

/** Opens (or finds) the chat with someone, for the Message button on profiles. */
export function useOpenChat() {
  return useMutation({ mutationFn: (to: string) => api<ChatSummary>("POST", "/chats", { to }) });
}

export function useChatAction(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (action: "read" | "accept" | "decline") => api("POST", `/chats/${id}/${action}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: CHATS }),
  });
}

export interface Outgoing {
  body: string;
  photos: File[];
  voice?: { blob: Blob; ms: number; peaks?: number[] };
  /** A GIPHY id (ADR 0034). */
  gif?: string;
}

/** Sends text, photos and a voice note in one message; it shows in the chat right away. */
export function useSendChat(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (out: Outgoing) => {
      const form = new FormData();
      form.set("body", out.body);
      for (const photo of out.photos) form.append("photos", photo);
      if (out.gif) form.set("gif", out.gif);
      if (out.voice) {
        form.set("voice", out.voice.blob, "voice");
        form.set("voiceMs", String(Math.round(out.voice.ms)));
        if (out.voice.peaks?.length) form.set("peaks", JSON.stringify(out.voice.peaks));
      }
      const response = await fetch(`/api/v1/chats/${id}/messages`, {
        method: "POST",
        credentials: "same-origin",
        headers: { [CLIENT_HEADER]: CLIENT_HEADER_VALUE },
        body: form,
        signal: AbortSignal.timeout(60_000),
      });
      const data = (await response.json().catch(() => null)) as ChatMessage | ApiProblem | null;
      if (!response.ok) throw new ApiRequestError(data as ApiProblem);
      return data as ChatMessage;
    },
    onSuccess: (message) => {
      queryClient.setQueryData<ChatThread>([...CHATS, "thread", id], (thread) =>
        thread ? { ...thread, items: [...thread.items, message] } : thread,
      );
      void queryClient.invalidateQueries({ queryKey: [...CHATS, "list"] });
    },
  });
}

/** React to a message, or take it back with null (ADR 0037). The change shows straight away. */
export function useReact(chatId: string, me: string | undefined) {
  const queryClient = useQueryClient();
  const key = [...CHATS, "thread", chatId];
  return useMutation({
    mutationFn: ({ messageId, emoji }: { messageId: string; emoji: string | null }) =>
      api<void>("PUT", `/chats/${chatId}/messages/${messageId}/reaction`, { emoji }),
    onMutate: ({ messageId, emoji }) =>
      queryClient.setQueryData<ChatThread>(key, (thread) =>
        thread && me
          ? {
              ...thread,
              items: thread.items.map((m) =>
                m.id !== messageId
                  ? m
                  : {
                      ...m,
                      reactions: [
                        ...(m.reactions ?? []).filter((r) => r.accountId !== me),
                        ...(emoji ? [{ emoji, accountId: me }] : []),
                      ],
                    },
              ),
            }
          : thread,
      ),
    onSettled: () => queryClient.invalidateQueries({ queryKey: key }),
  });
}

/** Unsend your own message: gone for both (ADR 0037). */
export function useUnsend(chatId: string) {
  const queryClient = useQueryClient();
  const key = [...CHATS, "thread", chatId];
  return useMutation({
    mutationFn: (messageId: string) => api<void>("DELETE", `/chats/${chatId}/messages/${messageId}`),
    onMutate: (messageId) =>
      queryClient.setQueryData<ChatThread>(key, (thread) =>
        thread ? { ...thread, items: thread.items.filter((m) => m.id !== messageId) } : thread,
      ),
    onSettled: () => queryClient.invalidateQueries({ queryKey: CHATS }),
  });
}

/** Share a post or listing with several people at once (ADR 0040). */
export function useShare() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: ShareInput) => api<ShareResult>("POST", "/chats/share", input),
    onSuccess: (_result, input) => {
      void queryClient.invalidateQueries({ queryKey: ["chats"] });
      for (const g of input.groups ?? [])
        void queryClient.invalidateQueries({ queryKey: ["groups", "posts", g] });
    },
  });
}

/**
 * Who the share sheet offers (ADR 0051): people (same car first, marked by the server) and the
 * groups you may post in; with `q`, matches by name. The server also says if it must stay in a group.
 */
export function useShareTargets(q: string, kind: "post" | "listing", id: string) {
  return useQuery({
    queryKey: ["chats", "share-targets", q, kind, id],
    queryFn: () =>
      api<ShareTargets>("GET", `/chats/share/targets?${new URLSearchParams({ q, kind, id }).toString()}`),
    staleTime: 30_000,
    placeholderData: (previous) => previous,
  });
}
