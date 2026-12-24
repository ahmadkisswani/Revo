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

const PAGES: Record<SearchKind, PageLoader> = {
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

/**
 * Things per page and pages per kind per cron run. Small on purpose: each page is one batch
 * on the search database, and the cron must not crowd D1 (P1-3, ADR 0064).
 */
export const BACKFILL_PAGE_SIZE = 25;
const PAGES_PER_RUN = 2;

type PageLoader = (
  env: Env,
  after: string | null,
  limit: number,
) => Promise<{ docs: SearchDoc[]; cursor: string | null }>;

export interface BackfillOptions {
  /** Time (ms) by which to stop; checked before each page. */
  deadline?: number;
  now?: () => number;
  /** Other page loaders, for tests. */
  pages?: Partial<Record<SearchKind, PageLoader>>;
}

/**
 * The first fill of the index, a few pages each cron run, then the waiting meaning vectors.
 * One call at a time. Idempotent: it remembers where it got to, and re-sending a thing just
 * updates it. Once all kinds are filled, a run is one read and the vectors step.
 */
export async function backfillSearch(env: Env, options: BackfillOptions = {}): Promise<void> {
  const now = options.now ?? Date.now;
  const deadline = options.deadline ?? Infinity;
  const states = await env.SEARCH.backfillStates();
  for (const kind of ["person", "post", "listing"] as const) {
    let state = states[kind];
    const load = options.pages?.[kind] ?? PAGES[kind];
    for (let page = 0; page < PAGES_PER_RUN && !state.done; page++) {
      if (now() >= deadline) return;
      const { docs, cursor } = await load(env, state.cursor, BACKFILL_PAGE_SIZE);
      if (docs.length > 0) await env.SEARCH.upsert(docs);
      state = { cursor, done: docs.length < BACKFILL_PAGE_SIZE };
      await env.SEARCH.saveBackfill(kind, state.cursor, state.done);
    }
  }
  if (now() >= deadline) return;
  await env.SEARCH.embedPending(undefined, BACKFILL_PAGE_SIZE * 2);
}
