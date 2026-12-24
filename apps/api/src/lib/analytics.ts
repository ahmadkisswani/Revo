import type { MiddlewareHandler } from "hono";
import type { AppEnv, Caller, Env } from "../env";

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
  await env.ANALYTICS_DB.prepare(
    "INSERT OR IGNORE INTO active_days (day, account_id, country, platform, app) VALUES (?, ?, ?, ?, ?)",
  )
    .bind(
      new Date().toISOString().slice(0, 10),
      caller.accountId,
      /^[A-Z]{2}$/.test(country) ? country : "XX",
      platformOf(request.headers.get("user-agent") ?? undefined),
      caller.via === "token" ? "phone-app" : "web",
    )
    .run();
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
  c.executionCtx.waitUntil(
    c.env.ANALYTICS_DB.prepare(
      `INSERT INTO api_hourly (hour, requests, errors, total_ms, sampled) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (hour) DO UPDATE SET requests = requests + excluded.requests, errors = errors + excluded.errors,
         total_ms = total_ms + excluded.total_ms, sampled = sampled + excluded.sampled`,
    )
      .bind(
        new Date().toISOString().slice(0, 13),
        sampled ? SAMPLE : 0,
        failed ? 1 : 0,
        sampled ? ms : 0,
        sampled ? 1 : 0,
      )
      .run()
      .catch(() => undefined),
  );
};

/** A leaving account's active days are deleted for good (ADR 0043, 0056). */
export async function forgetActiveDays(env: Env, accountId: string): Promise<void> {
  await env.ANALYTICS_DB.prepare("DELETE FROM active_days WHERE account_id = ?").bind(accountId).run();
}
