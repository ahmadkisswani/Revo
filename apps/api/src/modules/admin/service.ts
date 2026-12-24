import type { AdminOverview, AdminRole, AiDecisionLog, REPORT_KINDS } from "@revo/contracts";
import type { Env } from "../../env";
import { ApiError } from "../../lib/errors";
import { displayNames } from "../people/service";
import { removeReported, restoreReported } from "../reports/service";
import { analyse } from "./analysis";
import { activeOn, activePerDay, activeSince, apiHoursSince, topActiveBy } from "../../lib/analytics";
import { databaseBytes } from "../../lib/database-size";
import { accountsCount, accountsPerDay } from "../auth/public";
import { marketPerDay } from "../market/public";
import { postsPerDay } from "../posts/public";
import { assertMayActOn } from "./roles";

const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString().slice(0, 13);

/** The databases whose size the dashboard shows (10 GB is the limit for each). */
const SIZED = ["AUTH_DB", "PEOPLE_DB", "GARAGE_DB", "MARKET_DB", "POSTS_DB", "ANALYTICS_DB"] as const;

/** Everything on the dashboard, for the last 30 days, with the numbers worked out (ADR 0025, 0047, 0052). */
export async function overview(env: Env): Promise<AdminOverview> {
  const since = daysAgo(29);
  const [totalUsers, signUps, active, dau, wau, mau, countries, platforms, apps] = await Promise.all([
    accountsCount(env),
    accountsPerDay(env, since),
    activePerDay(env, since),
    activeOn(env, daysAgo(0)),
    activeSince(env, daysAgo(6)),
    activeSince(env, since),
    topActiveBy(env, "country", since),
    topActiveBy(env, "platform", since),
    topActiveBy(env, "app", since),
  ]);
  const [posts, likes, comments, listings, messages, health] = await Promise.all([
    postsPerDay(env, "posts", since),
    postsPerDay(env, "likes", since),
    postsPerDay(env, "comments", since),
    marketPerDay(env, "listings", since),
    marketPerDay(env, "messages", since),
    apiHoursSince(env, hoursAgo(48)),
  ]);
  const databases = await Promise.all(
    SIZED.map(async (name) => ({
      name: name.replace("_DB", "").toLowerCase(),
      bytes: await databaseBytes(env[name]),
    })),
  );
  const raw = {
    databases,
    users: { total: totalUsers, today: dau, week: wau, month: mau, signUps, active },
    countries,
    platforms,
    apps,
    content: { posts, likes, comments, listings, messages },
    health,
  };
  return { generatedAt: new Date().toISOString(), ...raw, analysis: analyse(raw) };
}

/** The AI's decisions with the names of the people involved (ADR 0067): a read-only log. */
export async function decisionLog(env: Env, role: AdminRole): Promise<AiDecisionLog> {
  const log = await env.MODERATION.decisionLog(100);
  const names = await displayNames(
    env,
    log.decisions.map((d) => d.ownerId).filter(Boolean),
  );
  const canUndo = role === "super";
  return {
    decisions: log.decisions.map((d) => ({
      ...d,
      ownerName: names.get(d.ownerId) ?? "",
      canUndo: canUndo && d.canUndo,
    })),
    waiting: log.waiting,
    canUndo,
  };
}

/** The super admin reverses one AI decision (emergency undo), and brings content back where Revo can. */
export async function undoDecision(env: Env, admin: string, id: string) {
  const undone = await env.MODERATION.undoDecision(id, admin);
  if (undone.result === "missing") throw ApiError.notFound();
  if (undone.result === "nothing") throw ApiError.conflict("decision.nothingToUndo");
  if (undone.restore) await restoreReported(env, undone.restore.kind, undone.restore.targetId);
}

/** Super admin only (emergency): takes the reported thing down, or closes its reports. */
export async function decideReport(
  env: Env,
  admin: string,
  input: {
    kind: (typeof REPORT_KINDS)[number];
    targetId: string;
    parentId?: string | null;
    action: "remove" | "dismiss";
  },
) {
  if (input.action === "remove")
    await removeReported(env, admin, input.kind, input.targetId, input.parentId ?? null);
  else await env.MODERATION.closeReports(input.kind, input.targetId, "dismissed", admin);
}

/** Super admin only (emergency): suspends someone (days = 0: for good). Never yourself. */
export async function suspendAccount(
  env: Env,
  actor: { id: string; role: AdminRole },
  accountId: string,
  days: number,
) {
  if (accountId === actor.id) throw ApiError.conflict("You can't suspend yourself");
  await assertMayActOn(env, actor.role, accountId);
  await env.MODERATION.suspend(accountId, days, actor.id);
}

/** Super admin only (emergency): answers an appeal and tells the person (in the background). */
export async function decideAppeal(
  env: Env,
  admin: string,
  appealId: string,
  accept: boolean,
  wait: (work: Promise<unknown>) => void,
) {
  const accountId = await env.MODERATION.decideAppeal(appealId, accept, admin);
  if (!accountId) throw ApiError.notFound();
  wait(
    env.ALERTS.notify([accountId], { kind: "appeal", url: "/home", extra: accept ? "accepted" : "rejected" }),
  );
}
