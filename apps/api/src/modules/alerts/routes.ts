import { Hono } from "hono";
import type { AppEnv } from "../../env";
import { rateLimit } from "../../middleware/rate-limit";
import { callerOf, requireCaller } from "../../middleware/session";

/**
 * /api/v1/alerts — checked here (session, rate limit), answered by the alerts service over its
 * service binding. The service trusts the account id it is given, so only this Worker calls it.
 */
export const alertsRoutes = new Hono<AppEnv>()
  .use(requireCaller)
  .get("/", async (c) =>
    c.json(await c.env.ALERTS.list(callerOf(c).accountId, c.req.query("cursor") || undefined)),
  )
  .get("/unread", async (c) => c.json({ count: await c.env.ALERTS.unreadCount(callerOf(c).accountId) }))
  .post("/read", rateLimit("WRITE_LIMITER", "alerts"), async (c) => {
    await c.env.ALERTS.markAllRead(callerOf(c).accountId);
    return c.body(null, 204);
  });
