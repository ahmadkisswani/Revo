import { viewsInput } from "@revo/contracts";
import { Hono } from "hono";
import type { AppEnv } from "../../env";
import { parseBody } from "../../lib/validation";
import { rateLimit } from "../../middleware/rate-limit";
import { callerOf, requireCaller } from "../../middleware/session";
import { forgetViews, postFacts, recordViews } from "../posts/service";
import { learnPosts, viewWeight } from "./learn";

/** /api/v1/foryou — time on screen, and "Your interests" (ADR 0023). */
export const foryouRoutes = new Hono<AppEnv>()
  .use(requireCaller)
  // The app sends what was on screen about once a minute; learning happens after the answer.
  .post("/views", rateLimit("WRITE_LIMITER", "views"), async (c) => {
    const me = callerOf(c).accountId;
    const { views } = await parseBody(c.req.raw, viewsInput);
    const real = await postFacts(
      c.env,
      views.map((view) => view.postId),
    );
    const known = views.filter((view) => real.has(view.postId));
    await recordViews(c.env, me, known);
    const learning = known
      .map((view) => ({ postId: view.postId, weight: viewWeight(view.ms, view.opened) }))
      .filter((item) => item.weight > 0);
    if (learning.length > 0) {
      c.executionCtx.waitUntil(
        learnPosts(c.env, me, learning).catch((error) => console.error("learn views", error)),
      );
    }
    return c.body(null, 204);
  })
  .get("/interests", async (c) => c.json({ interests: await c.env.SEARCH.interests(callerOf(c).accountId) }))
  .delete("/interests", rateLimit("WRITE_LIMITER", "interests"), async (c) => {
    const me = callerOf(c).accountId;
    await Promise.all([c.env.SEARCH.forget(me), forgetViews(c.env, me)]);
    return c.body(null, 204);
  });
