import { Hono } from "hono";
import type { AppEnv } from "../../env";
import { ApiError } from "../../lib/errors";
import { isOwnOrigin } from "../../middleware/security";
import { callerOf, requireCaller } from "../../middleware/session";
import { LIVE_SESSION_HEADER, LIVE_UNTIL_HEADER } from "./hub";

/**
 * GET /api/v1/live opens the live connection for the signed-in person. Browsers send the session
 * cookie with it; the Origin must be Revo's own, so another site cannot open it in your name.
 */
export const liveRoutes = new Hono<AppEnv>().get("/", requireCaller, async (c) => {
  if (c.req.header("Upgrade") !== "websocket") throw ApiError.validation({ live: "live.websocket" });
  const origin = c.req.header("Origin")?.replace(/\/$/, "");
  // Phone apps sign in with a bearer token and send no Origin; browsers must come from Revo.
  const app = callerOf(c).via === "token" && !origin;
  if (!app && (!origin || !isOwnOrigin(c.env, origin, c.req.url))) {
    throw ApiError.forbidden("Origin not allowed");
  }
  const caller = callerOf(c);
  const hub = c.env.LIVE.get(c.env.LIVE.idFromName(caller.accountId));
  // The hub closes this socket when its sign-in ends or (phones) its access token runs out (ADR 0074).
  const headers = new Headers(c.req.raw.headers);
  headers.set(LIVE_SESSION_HEADER, caller.sessionId);
  headers.delete(LIVE_UNTIL_HEADER);
  if (caller.accessExpiresAt) headers.set(LIVE_UNTIL_HEADER, caller.accessExpiresAt);
  return hub.fetch(new Request(c.req.raw, { headers }));
});
