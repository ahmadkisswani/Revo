import type { SearchDoc } from "@revo/search";
import type { Env } from "../../env";
import type { SearchKind } from "../../events";
import { listingSearchDoc, listingSearchDocs } from "../market/service";
import { personSearchDoc, personSearchDocs } from "../people/service";
import { postSearchDoc, postSearchDocs } from "../posts/service";

const LOADERS: Record<SearchKind, (env: Env, id: string) => Promise<SearchDoc | null>> = {
  post: postSearchDoc,
  person: personSearchDoc,
  listing: listingSearchDoc,
};

const PAGES: Record<
  SearchKind,
  (env: Env, after: string | null, limit: number) => Promise<{ docs: SearchDoc[]; cursor: string | null }>
> = {
  person: personSearchDocs,
  post: postSearchDocs,
  listing: listingSearchDocs,
};

/**
 * Sends the current state of one thing to the search service: its text if it still exists,
 * or a removal. Reading the current state (not the event's copy) makes it safe to repeat and
 * safe when events arrive out of order.
 */
export async function reindex(env: Env, kind: SearchKind, id: string): Promise<void> {
  const doc = await LOADERS[kind](env, id);
  if (doc) await env.SEARCH.upsert([doc]);
  else await env.SEARCH.remove(kind, id);
}

/** Pages per kind per cron run (each up to 50 things). */
const PAGE_SIZE = 50;
const PAGES_PER_RUN = 4;

/**
 * The first fill of the index, a few pages each cron run, then the waiting meaning vectors.
 * Idempotent: it remembers where it got to, and re-sending a thing just updates it.
 */
export async function backfillSearch(env: Env): Promise<void> {
  for (const kind of ["person", "post", "listing"] as const) {
    let state: { cursor: string | null; done: boolean } = await env.SEARCH.backfillState(kind);
    for (let page = 0; page < PAGES_PER_RUN && !state.done; page++) {
      const { docs, cursor } = await PAGES[kind](env, state.cursor, PAGE_SIZE);
      if (docs.length > 0) await env.SEARCH.upsert(docs);
      state = { cursor, done: docs.length < PAGE_SIZE };
      await env.SEARCH.saveBackfill(kind, state.cursor, state.done);
    }
  }
  await env.SEARCH.embedPending(undefined, 50);
}
