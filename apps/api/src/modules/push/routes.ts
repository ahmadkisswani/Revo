import { pushDeviceInput, pushPrefsInput, pushSubscriptionInput } from "@revo/contracts";
import { Hono } from "hono";
import type { AppEnv, Caller } from "../../env";
import { ApiError } from "../../lib/errors";
import { parseBody } from "../../lib/validation";
import { rateLimit } from "../../middleware/rate-limit";
import { callerOf, requireAppDevice, requireCaller } from "../../middleware/session";

/** The phone's own id: requireAppDevice checked it is this sign-in's. */
const deviceIdOf = (c: { get(key: "caller"): Caller | null }) => callerOf(c).deviceId!;

/** A person's display name, for "Lina sent you a message" (kept here for older imports). */
export { displayNameOf as displayName } from "../people/service";

/** /api/v1/push — phone notifications (ADR 0032). */
export const pushRoutes = new Hono<AppEnv>()
  // Public: the browser needs it before it can subscribe. null = notifications aren't set up.
  .get("/key", async (c) =>
    c.json({ key: await c.env.ALERTS.pushKey() }, 200, { "Cache-Control": "public, max-age=3600" }),
  )
  .use(requireCaller)
  .post("/subscriptions", async (c) => {
    const { endpoint } = await parseBody(c.req.raw, pushSubscriptionInput);
    if (!(await c.env.ALERTS.subscribe(callerOf(c).accountId, endpoint)))
      throw ApiError.validation({ endpoint: "push.endpoint" });
    return c.body(null, 204);
  })
  .delete("/subscriptions", async (c) => {
    const { endpoint } = await parseBody(c.req.raw, pushSubscriptionInput);
    await c.env.ALERTS.unsubscribe(callerOf(c).accountId, endpoint);
    return c.body(null, 204);
  })
  .get("/settings", async (c) =>
    c.json(await c.env.ALERTS.pushPrefs(callerOf(c).accountId), 200, {
      "Cache-Control": "private, no-store",
    }),
  )
  .put("/settings", async (c) => {
    const prefs = await parseBody(c.req.raw, pushPrefsInput);
    await c.env.ALERTS.savePushPrefs(callerOf(c).accountId, prefs);
    return c.json(prefs);
  })
  // The phone asks this when a push arrives: pushes carry nothing themselves.
  .get("/latest", async (c) =>
    c.json({ latest: await c.env.ALERTS.latestPush(callerOf(c).accountId) }, 200, {
      "Cache-Control": "private, no-store",
    }),
  )
  // The phone app's push token (ADR 0080), for this phone and this sign-in.
  .use("/device", requireAppDevice)
  .get("/device", async (c) =>
    c.json({ on: await c.env.ALERTS.deviceOn(callerOf(c).accountId, deviceIdOf(c)) }, 200, {
      "Cache-Control": "private, no-store",
    }),
  )
  .put("/device", rateLimit("WRITE_LIMITER", "push-device"), async (c) => {
    const caller = callerOf(c);
    const deviceId = deviceIdOf(c);
    const { platform, token } = await parseBody(c.req.raw, pushDeviceInput);
    const saved = await c.env.ALERTS.saveDevice(caller.accountId, {
      deviceId,
      sessionId: caller.sessionId,
      platform,
      token,
    });
    // This phone id is another account's: never taken over (that account signs out first).
    if (!saved) throw ApiError.conflict("push.otherAccount");
    return c.body(null, 204);
  })
  .delete("/device", rateLimit("WRITE_LIMITER", "push-device"), async (c) => {
    await c.env.ALERTS.removeDevice(callerOf(c).accountId, deviceIdOf(c));
    return c.body(null, 204);
  });
