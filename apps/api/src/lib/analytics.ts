import type { MiddlewareHandler } from "hono";
import { matchedRoutes } from "hono/route";
import type { AppEnv, Caller, Env } from "../env";
import {
  activeDayRowsOf,
  activeOnRow,
  activePerDayRows,
  activeSinceRow,
  addApiError,
  addApiHour,
  apiHourRows,
  deleteActiveDaysOf,
  insertActiveDay,
  topActiveRows,
} from "./analytics-repository";

/**
 * Who is active and how the API is doing (ADR 0025). The analytics database belongs to this file:
 * other code asks these functions and never reads its tables; the SQL is in analytics-repository.ts.
 */

/** The device family from the browser's user agent. */
export function platformOf(userAgent: string | undefined): string {
  const ua = (userAgent ?? "").toLowerCase();
  if (/iphone|ipad|ipod|ios/.test(ua)) return "ios";
  if (ua.includes("android")) return "android";
  if (ua.includes("windows")) return "windows";
  if (ua.includes("mac os") || ua.includes("macintosh")) return "mac";
  if (ua.includes("linux")) return "linux";
  return "other";
}

/** Marks someone active today (once a day per person; ADR 0025). */
export async function recordActive(env: Env, caller: Caller, request: Request): Promise<void> {
  const country = (request as Request & { cf?: { country?: string } }).cf?.country ?? "XX";
  await insertActiveDay(env, {
    day: new Date().toISOString().slice(0, 10),
    accountId: caller.accountId,
    country: /^[A-Z]{2}$/.test(country) ? country : "XX",
    platform: platformOf(request.headers.get("user-agent") ?? undefined),
    app: caller.via === "token" ? "phone-app" : "web",
  });
}

/** 1 in 100 requests is timed; every server error is counted. */
const SAMPLE = 100;

/** Health counters for the admin dashboard, written after the answer is sent. */
export const requestMetrics: MiddlewareHandler<AppEnv> = async (c, next) => {
  const started = Date.now();
  await next();
  const failed = c.res.status >= 500;
  const sampled = Math.random() < 1 / SAMPLE;
  if (!failed && !sampled) return;
  const ms = Date.now() - started;
  const hour = new Date().toISOString().slice(0, 13);
  if (failed) {
    // The route's pattern ("/posts/:id"), so no ids are kept and the same error adds up (ADR 0086).
    const route = `${c.req.method} ${matchedRoutes(c).at(-1)?.path ?? "?"}`;
    const message = String(c.error ?? `status ${c.res.status}`).slice(0, 200);
    c.executionCtx.waitUntil(addApiError(c.env, { hour, route, message }).catch(() => undefined));
  }
  c.executionCtx.waitUntil(
    addApiHour(c.env, {
      hour,
      requests: sampled ? SAMPLE : 0,
      errors: failed ? 1 : 0,
      totalMs: sampled ? ms : 0,
      sampled: sampled ? 1 : 0,
    }).catch(() => undefined),
  );
};

// ---------------------------------------------------------------- for the admin dashboard and data export (ADR 0057)

/** People active on each day since that day (YYYY-MM-DD). */
export function activePerDay(env: Env, since: string): Promise<{ day: string; n: number }[]> {
  return activePerDayRows(env, since);
}

/** How many people were active on that day. */
export function activeOn(env: Env, day: string): Promise<number> {
  return activeOnRow(env, day);
}

/** How many different people were active from that day on. */
export function activeSince(env: Env, since: string): Promise<number> {
  return activeSinceRow(env, since);
}

/** The most common countries, platforms or apps among people active since that day. */
export function topActiveBy(
  env: Env,
  column: "country" | "platform" | "app",
  since: string,
): Promise<{ name: string; n: number }[]> {
  return topActiveRows(env, column, since);
}

/** Requests, errors and average time per hour from that hour (YYYY-MM-DDTHH) on. */
export async function apiHoursSince(env: Env, hour: string) {
  return (await apiHourRows(env, hour)).map((row) => ({
    hour: row.hour,
    requests: row.requests,
    errors: row.errors,
    avgMs: row.avg_ms,
  }));
}

/** Someone's active days for "download my data". */
export async function personalAnalyticsData(env: Env, accountId: string) {
  return { activeDays: await activeDayRowsOf(env, accountId) };
}

/** Removes someone's active days (account deletion). */
export async function forgetActiveDays(env: Env, accountId: string): Promise<void> {
  await deleteActiveDaysOf(env, accountId);
}
