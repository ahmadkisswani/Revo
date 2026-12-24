import type { QueryClient } from "@tanstack/react-query";

/** The Inbox list and its tab number are cached under this key (ADR 0054). */
export const INBOX = ["inbox"] as const;

/** Something changed in a chat or a market chat: the Inbox list and its tab number load again. */
export const refreshInbox = (queryClient: QueryClient) => queryClient.invalidateQueries({ queryKey: INBOX });
