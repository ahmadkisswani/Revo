import { pushPrefsInput, pushSubscriptionInput } from "@revo/contracts";
import { Hono } from "hono";
import type { AppEnv, Env } from "../../env";
import { ApiError } from "../../lib/errors";
import { parseBody } from "../../lib/validation";
import { callerOf, requireCaller } from "../../middleware/session";

/** A person's display name, for "Lina sent you a message". */
export async function displayName(env: Env, id: string): Promise<string> {
  const row = await env.PEOPLE_DB.prepare("SELECT display_name FROM profiles WHERE id = ?")
    .bind(id)
    .first<{ display_name: string }>();
  return row?.display_name ?? "";
}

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
  );
