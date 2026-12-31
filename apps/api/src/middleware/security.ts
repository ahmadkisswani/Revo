import { SITE } from "@revo/contracts/site";
import { CLIENT_HEADER, CLIENT_HEADER_VALUE } from "@revo/contracts";
import type { ErrorHandler, MiddlewareHandler } from "hono";
import type { AppEnv, Env } from "../env";
import { ApiError, internalProblem } from "../lib/errors";
import { newId } from "../lib/crypto";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export function allowedOrigins(env: Env): string[] {
  const extra = env.APP_ORIGINS.split(",")
    .map((origin) => origin.trim().replace(/\/$/, ""))
    .filter(Boolean);
  // Staging and production: the site's own addresses come from config/site.json (ADR 0084).
  const site = env.APP_ENV === "staging" || env.APP_ENV === "production" ? SITE[env.APP_ENV] : null;
  return [...new Set([...(site ? [site.publicOrigin, site.apiOrigin] : []), ...extra])];
}

/**
 * Whether a browser Origin is Revo's own: this host, or one listed in APP_ORIGINS. Anything that
 * isn't a valid URL (such as "null" from a sandboxed page or a file) is not ours.
 */
export function isOwnOrigin(env: Env, origin: string, requestUrl: string): boolean {
  let host: string;
  try {
    host = new URL(origin).host;
  } catch {
    return false;
  }
  return host === new URL(requestUrl).host || allowedOrigins(env).includes(origin);
}

/** Request id plus security headers on every API response. */
export const requestContext: MiddlewareHandler<AppEnv> = async (c, next) => {
  const requestId = c.req.header("cf-ray") ?? newId();
  c.set("requestId", requestId);
  c.set("caller", null);
  await next();
  c.header("X-Request-Id", requestId);
  if (!c.res.headers.has("Cache-Control")) c.header("Cache-Control", "no-store");
  c.header("X-Content-Type-Options", "nosniff");
  c.header("Referrer-Policy", "no-referrer");
  if (new URL(c.req.url).protocol === "https:") {
    c.header("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
};

/**
 * CSRF defence for cookie sessions: state-changing requests must carry the client header
 * (a cross-site form cannot set it) and, when the browser sends an Origin, it must be ours.
 */
export const csrfGuard: MiddlewareHandler<AppEnv> = async (c, next) => {
  // Bearer-token requests (phone apps) carry no cookie, and another website can't add the
  // Authorization header without our permission (no CORS), so there is nothing to forge.
  const tokenRequest = c.req.header("authorization")?.startsWith("Bearer ") && !c.req.header("cookie");
  if (!SAFE_METHODS.has(c.req.method) && !tokenRequest) {
    if (c.req.header(CLIENT_HEADER) !== CLIENT_HEADER_VALUE) {
      throw ApiError.forbidden("Missing client header");
    }
    const origin = c.req.header("origin")?.replace(/\/$/, "");
    if (origin && !isOwnOrigin(c.env, origin, c.req.url)) {
      throw ApiError.forbidden("Origin not allowed");
    }
  }
  await next();
};

/** Known errors become problem details; anything else is logged and hidden behind a generic 500. */
export const errorHandler: ErrorHandler<AppEnv> = (error, c) => {
  const requestId = c.get("requestId") ?? "unknown";
  if (error instanceof ApiError) {
    return c.json(error.toProblem(requestId), error.status, { "Content-Type": "application/problem+json" });
  }
  console.error(JSON.stringify({ level: "error", requestId, message: error.message, stack: error.stack }));
  return c.json(internalProblem(requestId), 500, { "Content-Type": "application/problem+json" });
};
