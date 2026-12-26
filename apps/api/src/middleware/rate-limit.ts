import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "../env";
import { sha256Hex } from "../lib/crypto";
import { ApiError } from "../lib/errors";

type LimiterName = "AUTH_LIMITER" | "WRITE_LIMITER";

/** Keys by signed-in account when there is one, otherwise by client IP. */
export function rateLimit(name: LimiterName, scope: string): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const limiter = c.env[name];
    if (limiter) {
      const caller = c.get("caller");
      const who = caller
        ? `account:${caller.accountId}`
        : `ip:${c.req.header("cf-connecting-ip") ?? "local"}`;
      const { success } = await limiter.limit({ key: `${scope}:${who}` });
      if (!success) throw ApiError.rateLimited();
    }
    await next();
  };
}

/** The limiter key for one email, hashed so the email itself is never sent to the limiter. */
export async function emailLimitKey(scope: string, email: string): Promise<string> {
  return `${scope}:email:${(await sha256Hex(email.trim().toLowerCase())).slice(0, 32)}`;
}

/**
 * A second limit keyed by the email in the JSON body, so guessing one account's password from
 * many addresses (IPs) is slowed down too, not only guessing from one address.
 */
export function rateLimitByEmail(name: LimiterName, scope: string): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const limiter = c.env[name];
    if (limiter) {
      const body = (await c.req.raw
        .clone()
        .json()
        .catch(() => null)) as { email?: unknown } | null;
      if (typeof body?.email === "string" && body.email.length <= 320) {
        const { success } = await limiter.limit({ key: await emailLimitKey(scope, body.email) });
        if (!success) throw ApiError.rateLimited();
      }
    }
    await next();
  };
}

/**
 * The refresh limit (ADR 0074), keyed by the refresh token's hash, not the IP: phones on mobile data
 * often share one IP, and one person's refreshes must not use up everyone else's.
 */
export function rateLimitByRefreshToken(name: LimiterName, scope: string): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const limiter = c.env[name];
    if (limiter) {
      const body = (await c.req.raw
        .clone()
        .json()
        .catch(() => null)) as { refreshToken?: unknown } | null;
      const token = typeof body?.refreshToken === "string" ? body.refreshToken.slice(0, 200) : "";
      const { success } = await limiter.limit({
        key: `${scope}:token:${(await sha256Hex(token)).slice(0, 32)}`,
      });
      if (!success) throw ApiError.rateLimited();
    }
    await next();
  };
}
