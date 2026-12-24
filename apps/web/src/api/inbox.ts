import type { Inbox } from "@revo/contracts";
import { useQuery } from "@tanstack/react-query";
import { api } from "./client";
import { useNamed } from "./chats";
import { INBOX } from "./inbox-key";
import { useSafetyNet } from "./live";

/** The Inbox as the server builds it (ADR 0054): merged, newest first, unread counted. */
export function useInbox() {
  const every = useSafetyNet(60_000);
  const named = useNamed();
  return useQuery({
    queryKey: [...INBOX, "list"],
    queryFn: () => api<Inbox>("GET", "/inbox"),
    select: (inbox): Inbox => ({
      ...inbox,
      items: inbox.items.map((item) => (item.type === "chat" ? { ...item, chat: named(item.chat) } : item)),
      requests: { ...inbox.requests, preview: inbox.requests.preview.map(named) },
    }),
    refetchInterval: every,
  });
}

/** The number on the Inbox tab. */
export function useInboxBadge() {
  const every = useSafetyNet(60_000);
  return useQuery({
    queryKey: [...INBOX, "badge"],
    queryFn: () => api<{ count: number }>("GET", "/inbox/badge"),
    select: (data) => data.count,
    refetchInterval: every,
  });
}
