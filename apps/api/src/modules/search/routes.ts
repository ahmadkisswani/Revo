import { SEARCH_MAX_CHARS, SEARCH_MIN_CHARS, type SearchResults, type SearchTab } from "@revo/contracts";
import type { SearchHit } from "@revo/search";
import { Hono } from "hono";
import type { AppEnv, Env } from "../../env";
import type { SearchKind } from "../../events";
import { ApiError } from "../../lib/errors";
import { callerOf, requireCaller } from "../../middleware/session";
import { listingsByIds } from "../market/service";
import { peopleByIds } from "../people/service";
import { postsByIds } from "../posts/service";

const TAB_KIND: Record<SearchTab, SearchKind | null> = {
  all: null,
  posts: "post",
  people: "person",
  listings: "listing",
};
/** On "All", a few of each kind. */
const ALL_LIMITS: Record<SearchKind, number> = { person: 5, post: 10, listing: 6 };
const PAGE = 20;

/**
 * Search results are the same for everyone, so the list of hits is cached for 30 seconds at the
 * edge: a popular search is answered without asking the search service again. A new post can
 * take up to that long to show for a search someone just made. Off in local development.
 */
async function cachedHits(
  env: Env,
  query: string,
  kind: SearchKind | null,
  wait: (p: Promise<unknown>) => void,
) {
  const cacheKey = new Request(
    `https://search.revo.internal/v1?kind=${kind ?? "all"}&q=${encodeURIComponent(query.toLowerCase())}`,
  );
  const cache = env.APP_ENV === "development" || typeof caches === "undefined" ? null : caches.default;
  const cached = await cache?.match(cacheKey);
  if (cached) return (await cached.json()) as SearchHit[];
  const hits = await env.SEARCH.search(query, kind);
  if (cache) {
    wait(
      cache.put(
        cacheKey,
        new Response(JSON.stringify(hits), { headers: { "Cache-Control": "public, max-age=30" } }),
      ),
    );
  }
  return hits;
}

export const searchRoutes = new Hono<AppEnv>().use(requireCaller).get("/", async (c) => {
  const query = (c.req.query("q") ?? "").trim();
  const tab = (c.req.query("tab") ?? "all") as SearchTab;
  if (!(tab in TAB_KIND)) throw ApiError.validation({ tab: "body.invalid" });
  const empty: SearchResults = { posts: [], people: [], listings: [], nextCursor: null };
  if (query.length < SEARCH_MIN_CHARS) return c.json(empty);
  if (query.length > SEARCH_MAX_CHARS) throw ApiError.validation({ q: "body.invalid" });

  const kind = TAB_KIND[tab];
  const hits = await cachedHits(c.env, query, kind, (promise) => c.executionCtx.waitUntil(promise));
  const ids = (of: SearchKind) => hits.filter((hit) => hit.kind === of).map((hit) => hit.id);

  let pick: Record<SearchKind, string[]>;
  let nextCursor: string | null = null;
  if (kind) {
    const offset = Math.max(0, Number(c.req.query("cursor") ?? 0) || 0);
    const all = ids(kind);
    pick = { person: [], post: [], listing: [], [kind]: all.slice(offset, offset + PAGE) };
    nextCursor = offset + PAGE < all.length ? String(offset + PAGE) : null;
  } else {
    pick = {
      person: ids("person").slice(0, ALL_LIMITS.person),
      post: ids("post").slice(0, ALL_LIMITS.post),
      listing: ids("listing").slice(0, ALL_LIMITS.listing),
    };
  }
  const me = callerOf(c).accountId;
  const [posts, people, listings] = await Promise.all([
    postsByIds(c.env, pick.post, me),
    peopleByIds(c.env, pick.person),
    listingsByIds(c.env, pick.listing),
  ]);
  return c.json({ posts, people, listings, nextCursor } satisfies SearchResults);
});
