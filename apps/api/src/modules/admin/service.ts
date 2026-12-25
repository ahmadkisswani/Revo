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

/**
 * The AI's decisions with the names of the people involved (ADR 0067): a read-only log. The super
 * admin also gets Undo and the appeals a person must answer.
 */
export async function decisionLog(env: Env, role: AdminRole, timeZone?: string): Promise<AiDecisionLog> {
  const isSuper = role === "super";
  const [log, appeals] = await Promise.all([
    env.MODERATION.decisionLog(100, timeZone),
    isSuper ? env.MODERATION.humanAppeals() : Promise.resolve([]),
  ]);
  const names = await displayNames(env, [
    ...log.decisions.map((d) => d.ownerId).filter(Boolean),
    ...appeals.map((a) => a.accountId),
  ]);
  return {
    decisions: log.decisions.map((d) => ({
      ...d,
      ownerName: names.get(d.ownerId) ?? "",
      canUndo: isSuper && d.canUndo,
    })),
    waiting: log.waiting,
    today: log.today,
    lastAiAt: log.lastAiAt,
    canUndo: isSuper,
    humanAppeals: appeals.map((a) => ({ ...a, name: names.get(a.accountId) ?? "" })),
  };
}

/** What Revo can bring back after an undo (ADR 0067). */
const RESTORABLE = new Set(["listing", "group"]);

/**
 * The super admin reverses one AI decision (emergency undo). The content comes back first; only
 * then is the undo written, so a failed restore can simply be tried again.
 */
export async function undoDecision(env: Env, admin: string, id: string) {
  const check = await env.MODERATION.undoCheck(id);
  if (check.result === "missing") throw ApiError.notFound();
  if (check.result === "nothing") throw ApiError.conflict("decision.nothingToUndo");
  if (check.restore) await restoreReported(env, check.restore.kind, check.restore.targetId);
  // Only listings and groups come back; a deleted post or comment, a removed message or a cleared
  // bio can't, so the log must not say "restored" for them.
  const restored = check.restore !== null && RESTORABLE.has(check.restore.kind);
  const undone = await env.MODERATION.undoDecision(id, admin, restored);
  if (undone.result !== "done") throw ApiError.conflict("decision.nothingToUndo");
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

/**
 * Super admin only: answers an appeal the AI handed over (or one against their own suspension),
 * brings content back and tells the person (in the background).
 */
export async function decideAppeal(
  env: Env,
  admin: string,
  appealId: string,
  accept: boolean,
  wait: (work: Promise<unknown>) => void,
) {
  const answered = await env.MODERATION.decideAppeal(appealId, accept, admin);
  if (!answered) throw ApiError.notFound();
  if (answered.restore) await restoreReported(env, answered.restore.kind, answered.restore.targetId);
  wait(
    env.ALERTS.notify([answered.accountId], {
      kind: "appeal",
      url: "/settings/standing",
      extra: accept ? "accepted" : "rejected",
    }),
  );
}
