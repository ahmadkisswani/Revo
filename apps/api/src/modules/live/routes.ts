import { Hono } from "hono";
import type { AppEnv } from "../../env";
import { ApiError } from "../../lib/errors";
import { isOwnOrigin } from "../../middleware/security";
import { callerOf, requireCaller } from "../../middleware/session";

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
  const hub = c.env.LIVE.get(c.env.LIVE.idFromName(callerOf(c).accountId));
  return hub.fetch(c.req.raw);
});
