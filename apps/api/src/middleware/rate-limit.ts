import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "../env";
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
