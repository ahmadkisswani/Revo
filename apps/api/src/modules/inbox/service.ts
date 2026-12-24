import type { Inbox, InboxItem } from "@revo/contracts";
import type { Env } from "../../env";
import { listChats } from "../chats/service";
import { listConversations } from "../market/service";
import { blockedSet } from "../people/service";

/** How many waiting requests come with the Inbox (the faces on the "Requests" row). */
export const REQUEST_PREVIEW = 2;

/**
 * The Inbox (ADR 0054): private chats and market chats in one list, newest first, with people
 * blocked either way left out; chat requests wait apart. No SQL of its own: it asks the chats
 * and market modules.
 */
export async function inboxFor(env: Env, me: string): Promise<Inbox> {
  const [chats, conversations, requests, blocked] = await Promise.all([
    listChats(env, me, "inbox"),
    listConversations(env, me),
    listChats(env, me, "requests"),
    blockedSet(env, me),
  ]);
  const items: InboxItem[] = [
    ...chats.map((chat): InboxItem => ({ type: "chat", at: chat.lastAt, unread: chat.unread, chat })),
    ...conversations
      .filter((conversation) => !blocked.has(conversation.with.id))
      .map((conversation): InboxItem => ({
        type: "market",
        at: conversation.lastMessage.at,
        unread: conversation.unread,
        conversation,
      })),
  ].sort((a, b) => b.at.localeCompare(a.at));
  return {
    items,
    unreadCount: items.filter((item) => item.unread).length,
    requests: { count: requests.length, preview: requests.slice(0, REQUEST_PREVIEW) },
  };
}

/** The number on the Inbox tab: rows with something new, plus requests waiting for an answer. */
export async function inboxBadge(env: Env, me: string): Promise<{ count: number }> {
  const inbox = await inboxFor(env, me);
  return { count: inbox.unreadCount + inbox.requests.count };
}
