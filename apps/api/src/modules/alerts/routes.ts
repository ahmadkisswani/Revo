import { Hono } from "hono";
import type { AppEnv } from "../../env";
import { rateLimit } from "../../middleware/rate-limit";
import { callerOf, requireCaller } from "../../middleware/session";
import { listAlerts, markAllRead, unreadCount } from "./service";

export const alertsRoutes = new Hono<AppEnv>()
  .use(requireCaller)
  .get("/", async (c) =>
    c.json(await listAlerts(c.env, callerOf(c).accountId, c.req.query("cursor") || undefined)),
  )
  .get("/unread", async (c) => c.json({ count: await unreadCount(c.env, callerOf(c).accountId) }))
  .post("/read", rateLimit("WRITE_LIMITER", "alerts"), async (c) => {
    await markAllRead(c.env, callerOf(c).accountId);
    return c.body(null, 204);
  });
