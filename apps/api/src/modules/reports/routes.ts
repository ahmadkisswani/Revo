import { reportInput } from "@revo/contracts";
import { Hono } from "hono";
import * as z from "zod/mini";
import type { AppEnv } from "../../env";
import { parseBody } from "../../lib/validation";
import { rateLimit } from "../../middleware/rate-limit";
import { callerOf, requireCaller } from "../../middleware/session";
import { appeal, myAppeal, myStanding, report } from "./service";

const appealInput = z.object({
  text: z.string().check(z.trim(), z.minLength(10, "appeal.short"), z.maxLength(1000, "appeal.long")),
  /** Appeal one decision (a strike or a warning) from my standing page; without it, my suspension. */
  decisionId: z.optional(z.string().check(z.minLength(1), z.maxLength(64))),
});

/** Reports (anyone signed in) and appeals (a suspended person). ADR 0031. */
export const reportRoutes = new Hono<AppEnv>()
  .post("/reports", requireCaller, rateLimit("WRITE_LIMITER", "report"), async (c) => {
    await report(c.env, callerOf(c).accountId, await parseBody(c.req.raw, reportInput));
    return c.body(null, 204);
  })
  .get("/appeals/mine", requireCaller, async (c) =>
    c.json({ appeal: await myAppeal(c.env, callerOf(c).accountId) }),
  )
  .post("/appeals", requireCaller, rateLimit("WRITE_LIMITER", "appeal"), async (c) => {
    const input = await parseBody(c.req.raw, appealInput);
    await appeal(c.env, callerOf(c).accountId, input, (w) => c.executionCtx.waitUntil(w));
    return c.body(null, 204);
  })
  // What was decided about my content and account, and why (ADR 0067). Never who reported.
  .get("/people/me/standing", requireCaller, async (c) =>
    c.json(await myStanding(c.env, callerOf(c).accountId), 200, { "Cache-Control": "private, no-store" }),
  );
