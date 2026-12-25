/**
 * GET /api/v1/public/... — shared posts, listings and profiles for people who are not signed in
 * (ADR 0073). No sign-in needed; a signed-in caller keeps their block rules. Rate limited per
 * address, never indexed by search engines, and kept only briefly in the browser's own cache.
 */
import { Hono, type MiddlewareHandler } from "hono";
import type { AppEnv } from "../../env";
import { ApiError } from "../../lib/errors";
import { publicLimit } from "./limit";
import { publicListing, publicPost, publicProfile } from "./service";

/** Seconds a browser may keep a found answer. Short, so turning links off soon shows everywhere. */
export const PUBLIC_MAX_AGE = 30;

const publicHeaders: MiddlewareHandler<AppEnv> = async (c, next) => {
  await next();
  c.header("X-Robots-Tag", "noindex, nofollow");
  c.header("Cache-Control", c.res.status === 200 ? `private, max-age=${PUBLIC_MAX_AGE}` : "no-store");
  c.header("Vary", "Cookie, Authorization");
};

/** Per address for people, per bot and address for link-preview bots (limit.ts). */
const publicRateLimit: MiddlewareHandler<AppEnv> = async (c, next) => {
  const { limiter, key } = publicLimit(c.req.raw);
  const allowed = (await c.env[limiter]?.limit({ key }))?.success ?? true;
  if (!allowed) throw ApiError.rateLimited();
  await next();
};

const viewerOf = (c: { get(key: "caller"): { accountId: string } | null }) =>
  c.get("caller")?.accountId ?? null;

export const publicRoutes = new Hono<AppEnv>()
  .use(publicHeaders, publicRateLimit)
  .get("/posts/:id", async (c) => c.json(await publicPost(c.env, c.req.param("id"), viewerOf(c))))
  .get("/listings/:id", async (c) => c.json(await publicListing(c.env, c.req.param("id"), viewerOf(c))))
  .get("/people/:ref", async (c) => c.json(await publicProfile(c.env, c.req.param("ref"), viewerOf(c))));
