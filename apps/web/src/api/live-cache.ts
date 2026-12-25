import type { LiveSignal, SyncArea } from "@revo/contracts";
import type { QueryClient, QueryKey } from "@tanstack/react-query";
import { bumpAvatar } from "./avatars";
import { ApiRequestError } from "./client";
import { forgetPhotos } from "./photo-cache";
import { removePosts } from "./posts";

/**
 * Turns what the server says changed into exact cache updates (ADR 0069). No rules here: the
 * server decides who is told what; this file only knows which saved data each signal touches.
 */

/** The cached data of each area the server can name in a "sync" signal. */
const AREAS: Record<SyncArea, QueryKey[]> = {
  posts: [["posts"], ["groups", "posts"]],
  people: [["people"], ["session"]],
  avatar: [["people", "me"]],
  garage: [["garage"]],
  market: [["market"]],
  groups: [["groups"]],
  chats: [["chats"], ["inbox"]],
  alerts: [["alerts"]],
  foryou: [["foryou"], ["posts", "feed", "foryou"]],
  session: [["session"]],
};

const refresh = (client: QueryClient, keys: QueryKey[]) => {
  for (const queryKey of keys) void client.invalidateQueries({ queryKey });
};

const myId = (client: QueryClient) => client.getQueryData<{ id?: string } | null>(["session"])?.id;

/**
 * Removes what is shown of someone: their posts from every list, their profile and post pages,
 * their saved photos and avatar. Used when you block them, here or on another device.
 */
export function purgePerson(client: QueryClient, accountId: string) {
  forgetPhotos(removePosts(client, (post) => post.author.id === accountId));
  for (const queryKey of [
    ["posts", "person", accountId],
    ["garage", "person", accountId],
    ["market", "person", accountId],
    ["people", "profile", accountId],
  ])
    client.removeQueries({ queryKey, type: "inactive" });
  bumpAvatar(accountId);
  refresh(client, [["people"], ["market"], ["groups", "posts"]]);
}

export function applySignal(client: QueryClient, signal: LiveSignal): void {
  switch (signal.type) {
    case "alert":
      refresh(client, [["alerts"]]);
      // Someone liked or commented on your post: an open post page shows it at once.
      if (signal.postId)
        refresh(client, [
          ["posts", "post", signal.postId],
          ["posts", "comments", signal.postId],
        ]);
      return;
    case "chat":
      // A private message: the chat, the list and the badge update at once (ADR 0029).
      refresh(client, [["chats"], ["inbox"]]);
      return;
    case "message":
      refresh(client, [["market", "thread", signal.conversationId], ["inbox"]]);
      return;
    case "sync": {
      for (const area of signal.areas ?? []) refresh(client, AREAS[area] ?? []);
      const me = myId(client);
      if (me && signal.areas?.includes("avatar")) bumpAvatar(me);
      return;
    }
    case "blocked":
      purgePerson(client, signal.accountId);
      return;
  }
}

/**
 * The live connection was closed for a while: signals sent meanwhile were missed, so what they
 * would have refreshed is refreshed now (only what is on screen asks the server at once).
 */
export function refreshAfterReconnect(client: QueryClient) {
  refresh(client, [["alerts"], ["inbox"], ["chats"], ["market", "thread"]]);
}

/**
 * A post that answers "not found" was deleted or taken down (or its author blocked you): it
 * leaves every list and its photos are dropped, wherever it was cached.
 */
export function onQueryError(client: QueryClient, queryKey: QueryKey, error: unknown) {
  if (!(error instanceof ApiRequestError) || (error.status !== 404 && error.status !== 410)) return;
  if (queryKey[0] === "posts" && queryKey[1] === "post" && typeof queryKey[2] === "string") {
    const id = queryKey[2];
    forgetPhotos(removePosts(client, (post) => post.id === id));
  }
}
