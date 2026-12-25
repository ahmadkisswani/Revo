import {
  dehydrate,
  hashKey,
  hydrate,
  type DehydratedState,
  type QueryClient,
  type QueryKey,
} from "@tanstack/react-query";
import { idbStore, type KeyValueStore } from "./idb";
import { forgetAllPhotos } from "./photo-cache";

/**
 * A saved copy of the app's data on the phone (ADR 0069), so Revo opens straight onto the last
 * feed, inbox and profile while it asks the server for the new ones (stale-while-revalidate).
 *
 * - Only the lists people open first are kept (KEEP, in order of importance). Private things that
 *   are not needed to open the app are never written: admin pages, chat messages, passkeys,
 *   birth year, search.
 * - Each entry is at most a week old; the whole copy is dropped when the data shapes change
 *   (the buster), when the person signs out, when the session ends, or when another account signs in.
 * - Restored data is old by definition, so every screen asks the server again when it opens.
 */
export const CACHE_KEY = "query-cache";
export const MAX_AGE_MS = 7 * 24 * 60 * 60_000;
/** About 1.5 MB of JSON; a feed page is a few kB, so this is far more than needed. */
export const MAX_BYTES = 1_500_000;

/** Query key starts that are kept, most important first (that order is used to fit the size cap). */
const KEEP: readonly (readonly string[])[] = [
  ["session"],
  ["auth", "config"],
  ["people", "me"],
  ["posts", "feed"],
  ["inbox"],
  ["alerts"],
  ["garage", "me"],
  ["posts", "saved"],
  ["market", "saved"],
  ["people", "notes"],
];

const rank = (key: QueryKey): number => KEEP.findIndex((start) => start.every((part, i) => key[i] === part));

export const persistable = (key: QueryKey): boolean => rank(key) >= 0;

const SESSION_HASH = hashKey(["session"]);

/**
 * Saved data stays in memory while the app is open (not the usual 5 minutes after leaving a
 * screen), so the saved copy doesn't lose the feed while the person is on another screen.
 */
function keepInMemory(client: QueryClient) {
  for (const start of KEEP) client.setQueryDefaults([...start], { gcTime: 24 * 60 * 60_000 });
}

interface Saved {
  buster: string;
  owner: string;
  savedAt: number;
  state: DehydratedState;
}

/** Never written, whatever the server sends: defence in depth. */
const SECRET = /^(password|token|sessionToken|secret|code)$/i;
const redact = (key: string, value: unknown) => (SECRET.test(key) ? undefined : value);

/** Only the first page of an endless list: enough to open the screen, small to store. */
function firstPage(data: unknown): unknown {
  if (data && typeof data === "object" && "pages" in data && "pageParams" in data) {
    const list = data as { pages: unknown[]; pageParams: unknown[] };
    return { pages: list.pages.slice(0, 1), pageParams: list.pageParams.slice(0, 1) };
  }
  return data;
}

function ownerOf(client: QueryClient): string | null {
  const session = client.getQueryData<{ id?: string } | null>(["session"]);
  return session && typeof session.id === "string" ? session.id : null;
}

/** What to save now, already as text, or null when nothing should be saved. */
export function snapshot(client: QueryClient, buster: string, now = Date.now()): string | null {
  const owner = ownerOf(client);
  if (!owner) return null;
  const state = dehydrate(client, {
    shouldDehydrateQuery: (query) => query.state.status === "success" && persistable(query.queryKey),
    shouldDehydrateMutation: () => false,
  });
  const queries = state.queries
    .map((query) => ({ ...query, state: { ...query.state, data: firstPage(query.state.data) } }))
    .sort((a, b) => rank(a.queryKey) - rank(b.queryKey));
  let bytes = 0;
  const kept: typeof queries = [];
  for (const query of queries) {
    const size = JSON.stringify(query, redact).length;
    if (bytes + size > MAX_BYTES) continue;
    bytes += size;
    kept.push(query);
  }
  const saved: Saved = { buster, owner, savedAt: now, state: { mutations: [], queries: kept } };
  return JSON.stringify(saved, redact);
}

/**
 * Puts the saved copy back into memory before the first screen. Returns whether anything came
 * back. A copy from other data shapes, without an owner, or too old is deleted instead.
 */
export async function restoreCache(
  client: QueryClient,
  store: KeyValueStore,
  { buster, now = Date.now() }: { buster: string; now?: number },
): Promise<boolean> {
  keepInMemory(client);
  const text = await store.get(CACHE_KEY).catch(() => undefined);
  if (!text) return false;
  let saved: Saved | null = null;
  try {
    saved = JSON.parse(text) as Saved;
  } catch {
    saved = null;
  }
  const fresh = (updatedAt: number) => now - updatedAt < MAX_AGE_MS;
  if (!saved || saved.buster !== buster || !saved.owner || !fresh(saved.savedAt)) {
    await store.del(CACHE_KEY);
    return false;
  }
  const queries = saved.state.queries.filter(
    (query) => persistable(query.queryKey) && fresh(query.state.dataUpdatedAt),
  );
  if (!queries.some((query) => query.queryHash === SESSION_HASH)) {
    await store.del(CACHE_KEY);
    return false;
  }
  hydrate(client, { mutations: [], queries });
  // Saved data is always old: every screen that shows it asks the server again when it opens,
  // whatever its usual "fresh for" time is (stale-while-revalidate).
  for (const query of queries)
    void client.invalidateQueries({ queryKey: query.queryKey, exact: true, refetchType: "none" });
  owner = saved.owner;
  return queries.length > 0;
}

/** Other open tabs of Revo: one signing out clears them all. */
const channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("revo-cache");

let active: { store: KeyValueStore; cancel: () => void } | null = null;
let owner: string | null = null;

/** Clears memory (all but the session itself) and the saved copy. */
async function wipe(client: QueryClient, store: KeyValueStore) {
  active?.cancel();
  client.removeQueries({ predicate: (query) => query.queryHash !== SESSION_HASH });
  await store.del(CACHE_KEY);
}

/**
 * Keeps the saved copy up to date: a moment after data changes, and at once when the app goes to
 * the background (phones may close it there). Watches the session: when it ends or another
 * account signs in, everything of the previous person is removed.
 */
export function persistCache(
  client: QueryClient,
  store: KeyValueStore,
  { buster, delayMs = 1000 }: { buster: string; delayMs?: number },
): { flush: () => Promise<void>; stop: () => void } {
  let timer: ReturnType<typeof setTimeout> | undefined;
  keepInMemory(client);
  owner ??= ownerOf(client);

  const write = async () => {
    clearTimeout(timer);
    timer = undefined;
    const text = snapshot(client, buster);
    if (text) await store.set(CACHE_KEY, text).catch(() => undefined);
    else await store.del(CACHE_KEY);
  };
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(() => void write(), delayMs);
  };

  const unsubscribe = client.getQueryCache().subscribe((event) => {
    if (event.type !== "updated" && event.type !== "removed" && event.type !== "added") return;
    const { query } = event;
    if (query.queryHash === SESSION_HASH && event.type === "updated" && query.state.status === "success") {
      const next = ownerOf(client);
      if (owner && next !== owner) {
        // Signed out somewhere, the session ran out, or another account: nothing of theirs stays.
        owner = next;
        queueMicrotask(() => void wipe(client, store));
        return;
      }
      owner = next;
      // Signed in, email confirmed: written at once, a reload right after must not show the old state.
      void write();
      return;
    }
    if (persistable(query.queryKey)) schedule();
  });

  const onHide = (event: Event) => {
    if ((event.type === "pagehide" || document.visibilityState === "hidden") && timer) void write();
  };
  const onMessage = (message: MessageEvent) => {
    if (message.data === "forget") void wipe(client, store);
  };
  document.addEventListener("visibilitychange", onHide);
  window.addEventListener("pagehide", onHide);
  channel?.addEventListener("message", onMessage);

  active = { store, cancel: () => clearTimeout(timer) };
  return {
    flush: write,
    stop: () => {
      clearTimeout(timer);
      unsubscribe();
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", onHide);
      channel?.removeEventListener("message", onMessage);
      if (active?.store === store) active = null;
      owner = null;
    },
  };
}

/**
 * Sign-out, account deletion: removes every saved copy of the person's data on this phone (the
 * data, the saved photos) and tells other open tabs to do the same.
 */
export async function forgetCache(client: QueryClient): Promise<void> {
  owner = null;
  const store = active?.store;
  active?.cancel();
  client.removeQueries({ predicate: (query) => query.queryHash !== SESSION_HASH });
  channel?.postMessage("forget");
  forgetAllPhotos();
  await (store ?? idbStore).del(CACHE_KEY);
}
