import { TIME_ZONE_HEADER, isTimeZone } from "@revo/contracts";
import { avatarUrls } from "../people/service";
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
  .get("/", async (c) => {
    const page = await c.env.ALERTS.list(callerOf(c).accountId, c.req.query("cursor") || undefined);
    // Profile photos come from people, in one query for the whole page.
    const avatars = await avatarUrls(
      c.env,
      page.items.map((alert) => alert.actor.id),
    );
    return c.json({
      ...page,
      items: page.items.map((alert) => ({
        ...alert,
        actor: { ...alert.actor, avatarUrl: avatars.get(alert.actor.id) ?? null },
      })),
    });
  })
  // The list in sections with folded rows, days in the app's own time zone (ADR 0055).
  .get("/sections", async (c) => {
    const zone = c.req.header(TIME_ZONE_HEADER);
    const page = await c.env.ALERTS.sections(
      callerOf(c).accountId,
      isTimeZone(zone) ? zone : "UTC",
      c.req.query("cursor") || undefined,
    );
    const avatars = await avatarUrls(
      c.env,
      page.sections.flatMap((section) => section.groups.flatMap((group) => group.actors.map((a) => a.id))),
    );
    return c.json({
      ...page,
      sections: page.sections.map((section) => ({
        ...section,
        groups: section.groups.map((group) => ({
          ...group,
          actors: group.actors.map((a) => ({ ...a, avatarUrl: avatars.get(a.id) ?? null })),
        })),
      })),
    });
  })
  .get("/unread", async (c) => c.json({ count: await c.env.ALERTS.unreadCount(callerOf(c).accountId) }))
  .post("/read", rateLimit("WRITE_LIMITER", "alerts"), async (c) => {
    await c.env.ALERTS.markAllRead(callerOf(c).accountId);
    return c.body(null, 204);
  });
