import { purgeDueAccounts } from "../auth/purge";
import type { AdminOverview } from "@revo/contracts";
import { Hono, type MiddlewareHandler } from "hono";
import type { AppEnv, Env } from "../../env";
import { sharedCache } from "../../lib/edge-cache";
import { ApiError } from "../../lib/errors";
import { callerOf, requireCaller } from "../../middleware/session";
import { parseBody } from "../../lib/validation";
import { checkReported, removeReported } from "../reports/service";
import { addAdmin, adminRole, assertMayActOn, listAdmins, removeAdmin } from "./roles";
import { REPORT_KINDS } from "@revo/contracts";
import * as z from "zod/mini";

const requireAdmin: MiddlewareHandler<AppEnv> = async (c, next) => {
  const caller = callerOf(c);
  // Not "forbidden": people who aren't admins shouldn't learn the admin area exists.
  const role = await adminRole(c.env, { id: caller.accountId, email: caller.email });
  if (!role) throw ApiError.notFound();
  c.set("adminRole", role);
  await next();
};

/** Only the super admin (ADR 0048). Admins see this exists, so here it is "forbidden". */
const requireSuper: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (c.get("adminRole") !== "super") throw ApiError.forbidden("admin.superOnly");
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
      `SELECT ${column} AS name, COUNT(DISTINCT account_id) AS n FROM active_days WHERE day >= ? GROUP BY ${column} ORDER BY n DESC LIMIT 250`,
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
export const adminRoutes = new Hono<AppEnv>()
  .use(requireCaller, requireAdmin)
  // Runs the deletions that are due now (the nightly job does the same; ADR 0043). In local
  // development only, `force` deletes one account that asked to be deleted without waiting.
  // Admins (ADR 0048): only the super admin adds or removes them.
  .get("/admins", requireSuper, async (c) => c.json({ admins: await listAdmins(c.env) }))
  .post("/admins", requireSuper, async (c) => {
    const { email } = await parseBody(
      c.req.raw,
      z.object({ email: z.string().check(z.trim(), z.minLength(3), z.maxLength(254)) }),
    );
    const added = await addAdmin(c.env, callerOf(c).accountId, email, (id) =>
      c.env.ALERTS.notify([id], { kind: "admin", url: "/admin", extra: "added" }),
    );
    return c.json(added, 201);
  })
  .delete("/admins/:id", requireSuper, async (c) => {
    await removeAdmin(c.env, c.req.param("id"));
    return c.body(null, 204);
  })
  .post("/purge-accounts", requireSuper, async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { force?: unknown };
    const force = typeof body.force === "string" ? body.force : undefined;
    return c.json({ deleted: await purgeDueAccounts(c.env, force) });
  })
  .get("/overview", async (c) =>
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
  )
  // ---- Reports queue and appeals (ADR 0031)
  .get("/reports", async (c) => {
    const [reports, appeals] = await Promise.all([
      c.env.MODERATION.openReports(),
      c.env.MODERATION.openAppeals(),
    ]);
    const names = await displayNames(c.env, [
      ...reports.map((r) => r.ownerId),
      ...appeals.map((a) => a.accountId),
    ]);
    return c.json(
      {
        reports: reports.map((r) => ({ ...r, ownerName: names.get(r.ownerId) ?? "" })),
        appeals: appeals.map((a) => ({ ...a, name: names.get(a.accountId) ?? "" })),
      },
      200,
      { "Cache-Control": "private, no-store" },
    );
  })
  // Runs the AI check now (it also runs every few minutes on its own).
  .post("/reports/check", async (c) => c.json(await checkReported(c.env)))
  .post("/reports/decide", async (c) => {
    const input = await parseBody(c.req.raw, decideInput);
    const admin = callerOf(c).accountId;
    if (input.action === "remove")
      await removeReported(c.env, admin, input.kind, input.targetId, input.parentId ?? null);
    else await c.env.MODERATION.closeReports(input.kind, input.targetId, "dismissed", admin);
    return c.body(null, 204);
  })
  .post("/suspend", async (c) => {
    const { accountId, days } = await parseBody(c.req.raw, suspendInput);
    if (accountId === callerOf(c).accountId) throw ApiError.conflict("You can't suspend yourself");
    await assertMayActOn(c.env, c.get("adminRole")!, accountId);
    await c.env.MODERATION.suspend(accountId, days);
    return c.body(null, 204);
  })
  .post("/appeals/:id", async (c) => {
    const { accept } = await parseBody(c.req.raw, z.object({ accept: z.boolean() }));
    const accountId = await c.env.MODERATION.decideAppeal(c.req.param("id"), accept, callerOf(c).accountId);
    if (!accountId) throw ApiError.notFound();
    c.executionCtx.waitUntil(
      c.env.ALERTS.notify([accountId], {
        kind: "appeal",
        url: "/home",
        extra: accept ? "accepted" : "rejected",
      }),
    );
    return c.body(null, 204);
  });

const decideInput = z.object({
  kind: z.enum(REPORT_KINDS),
  targetId: z.string().check(z.minLength(1), z.maxLength(64)),
  parentId: z.optional(z.nullable(z.string().check(z.maxLength(64)))),
  action: z.enum(["remove", "dismiss"]),
});
/** days = 0 means for good. */
const suspendInput = z.object({
  accountId: z.string().check(z.minLength(1), z.maxLength(64)),
  days: z.number().check(z.int(), z.gte(0), z.lte(365)),
});

async function displayNames(env: Env, ids: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map();
  const { results } = await env.PEOPLE_DB.prepare(
    `SELECT id, display_name FROM profiles WHERE id IN (SELECT value FROM json_each(?))`,
  )
    .bind(JSON.stringify(unique))
    .all<{ id: string; display_name: string }>();
  return new Map(results.map((r) => [r.id, r.display_name]));
}
