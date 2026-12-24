import type { AdminOverview, AdminRole, REPORT_KINDS } from "@revo/contracts";
import type { Env } from "../../env";
import { ApiError } from "../../lib/errors";
import { displayNames } from "../people/service";
import { removeReported } from "../reports/service";
import { analyse } from "./analysis";
import {
  activeOn,
  activePerDay,
  activeSince,
  apiHoursSince,
  countAccounts,
  createdPerDay,
  databaseBytes,
  topActiveBy,
} from "./repository";
import { assertMayActOn } from "./roles";

const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString().slice(0, 13);

/** The databases whose size the dashboard shows (10 GB is the limit for each). */
const SIZED = ["AUTH_DB", "PEOPLE_DB", "GARAGE_DB", "MARKET_DB", "POSTS_DB", "ANALYTICS_DB"] as const;

/** Everything on the dashboard, for the last 30 days, with the numbers worked out (ADR 0025, 0047, 0052). */
export async function overview(env: Env): Promise<AdminOverview> {
  const since = daysAgo(29);
  const [totalUsers, signUps, active, dau, wau, mau, countries, platforms, apps] = await Promise.all([
    countAccounts(env),
    createdPerDay(env.AUTH_DB, "accounts", since),
    activePerDay(env, since),
    activeOn(env, daysAgo(0)),
    activeSince(env, daysAgo(6)),
    activeSince(env, since),
    topActiveBy(env, "country", since),
    topActiveBy(env, "platform", since),
    topActiveBy(env, "app", since),
  ]);
  const [posts, likes, comments, listings, messages, hours] = await Promise.all([
    createdPerDay(env.POSTS_DB, "posts", since),
    createdPerDay(env.POSTS_DB, "likes", since),
    createdPerDay(env.POSTS_DB, "comments", since),
    createdPerDay(env.MARKET_DB, "listings", since),
    createdPerDay(env.MARKET_DB, "messages", since),
    apiHoursSince(env, hoursAgo(48)),
  ]);
  const health = hours.map((row) => ({
    hour: row.hour,
    requests: row.requests,
    errors: row.errors,
    avgMs: row.avg_ms,
  }));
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

/** Open reports and appeals with the names of the people involved (ADR 0031). */
export async function reviewQueue(env: Env) {
  const [reports, appeals] = await Promise.all([env.MODERATION.openReports(), env.MODERATION.openAppeals()]);
  const names = await displayNames(env, [
    ...reports.map((r) => r.ownerId),
    ...appeals.map((a) => a.accountId),
  ]);
  return {
    reports: reports.map((r) => ({ ...r, ownerName: names.get(r.ownerId) ?? "" })),
    appeals: appeals.map((a) => ({ ...a, name: names.get(a.accountId) ?? "" })),
  };
}

/** Takes the reported thing down, or closes its reports as nothing wrong. */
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

/** Suspends someone (days = 0: for good). Never yourself, never someone above you. */
export async function suspendAccount(
  env: Env,
  actor: { id: string; role: AdminRole },
  accountId: string,
  days: number,
) {
  if (accountId === actor.id) throw ApiError.conflict("You can't suspend yourself");
  await assertMayActOn(env, actor.role, accountId);
  await env.MODERATION.suspend(accountId, days);
}

/** Accepts or rejects an appeal and tells the person (in the background, through `wait`). */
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
