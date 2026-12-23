import type { AdminOverview } from "@revo/contracts";
import { Hono, type MiddlewareHandler } from "hono";
import type { AppEnv, Env } from "../../env";
import { sharedCache } from "../../lib/edge-cache";
import { ApiError } from "../../lib/errors";
import { callerOf, requireCaller } from "../../middleware/session";

/** Whether this account may open the admin area: its id (or email) is in ADMIN_IDS. */
export function isAdmin(env: Pick<Env, "ADMIN_IDS">, account: { id: string; email: string }): boolean {
  const allowed = (env.ADMIN_IDS ?? "")
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
  return allowed.includes(account.id.toLowerCase()) || allowed.includes(account.email.toLowerCase());
}

const requireAdmin: MiddlewareHandler<AppEnv> = async (c, next) => {
  const caller = callerOf(c);
  // Not "forbidden": people who aren't admins shouldn't learn the admin area exists.
  if (!isAdmin(c.env, { id: caller.accountId, email: caller.email })) throw ApiError.notFound();
  await next();
};

const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
type Day = { day: string; n: number };
const perDay = (db: D1Database, table: string, since: string) =>
  db
    .prepare(
      `SELECT substr(created_at, 1, 10) AS day, COUNT(*) AS n FROM ${table} WHERE created_at >= ? GROUP BY day ORDER BY day`,
    )
    .bind(since)
    .all<Day>()
    .then((r) => r.results);
const count = (db: D1Database, sql: string, ...args: unknown[]) =>
  db
    .prepare(sql)
    .bind(...args)
    .first<{ n: number }>()
    .then((row) => row?.n ?? 0);

/** The most common countries, platforms or apps among people active since that day. */
const top = (db: D1Database, column: "country" | "platform" | "app", since: string) =>
  db
    .prepare(
      `SELECT ${column} AS name, COUNT(DISTINCT account_id) AS n FROM active_days WHERE day >= ? GROUP BY ${column} ORDER BY n DESC LIMIT 12`,
    )
    .bind(since)
    .all<{ name: string; n: number }>()
    .then((r) => r.results);

/** Everything on the dashboard, for the last 30 days. Admin only; kept 5 minutes. */
async function overview(env: Env): Promise<AdminOverview> {
  const since = daysAgo(29);
  const a = env.ANALYTICS_DB;
  const [totalUsers, signUps, active, dau, wau, mau, countries, platforms, apps] = await Promise.all([
    count(env.AUTH_DB, "SELECT COUNT(*) AS n FROM accounts"),
    perDay(env.AUTH_DB, "accounts", since),
    a
      .prepare("SELECT day, COUNT(*) AS n FROM active_days WHERE day >= ? GROUP BY day ORDER BY day")
      .bind(since)
      .all<Day>()
      .then((r) => r.results),
    count(a, "SELECT COUNT(*) AS n FROM active_days WHERE day = ?", daysAgo(0)),
    count(a, "SELECT COUNT(DISTINCT account_id) AS n FROM active_days WHERE day >= ?", daysAgo(6)),
    count(a, "SELECT COUNT(DISTINCT account_id) AS n FROM active_days WHERE day >= ?", since),
    top(a, "country", since),
    top(a, "platform", since),
    top(a, "app", since),
  ]);
  const [posts, likes, comments, listings, messages, health] = await Promise.all([
    perDay(env.POSTS_DB, "posts", since),
    perDay(env.POSTS_DB, "likes", since),
    perDay(env.POSTS_DB, "comments", since),
    perDay(env.MARKET_DB, "listings", since),
    perDay(env.MARKET_DB, "messages", since),
    a
      .prepare(
        "SELECT hour, requests, errors, CASE WHEN sampled > 0 THEN total_ms / sampled ELSE 0 END AS avg_ms FROM api_hourly WHERE hour >= ? ORDER BY hour",
      )
      .bind(new Date(Date.now() - 48 * 3_600_000).toISOString().slice(0, 13))
      .all<{ hour: string; requests: number; errors: number; avg_ms: number }>()
      .then((r) =>
        r.results.map((row) => ({
          hour: row.hour,
          requests: row.requests,
          errors: row.errors,
          avgMs: row.avg_ms,
        })),
      ),
  ]);
  // How full each database is: D1 reports the file size with every answer (10 GB is the limit).
  const sized = ["AUTH_DB", "PEOPLE_DB", "GARAGE_DB", "MARKET_DB", "POSTS_DB", "ANALYTICS_DB"] as const;
  const databases = await Promise.all(
    sized.map(async (name) => {
      const result = await env[name].prepare("SELECT 1").run();
      return { name: name.replace("_DB", "").toLowerCase(), bytes: Number(result.meta.size_after ?? 0) };
    }),
  );
  return {
    generatedAt: new Date().toISOString(),
    databases,
    users: { total: totalUsers, today: dau, week: wau, month: mau, signUps, active },
    countries,
    platforms,
    apps,
    content: { posts, likes, comments, listings, messages },
    health,
  };
}

/** /api/v1/admin — the admin dashboard (ADR 0025). */
export const adminRoutes = new Hono<AppEnv>().use(requireCaller, requireAdmin).get("/overview", async (c) =>
  c.json(
    await sharedCache(
      c.env,
      "admin/v1/overview",
      300,
      () => overview(c.env),
      (w) => c.executionCtx.waitUntil(w),
    ),
    200,
    {
      "Cache-Control": "private, no-store",
    },
  ),
);
