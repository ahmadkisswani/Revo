import { reportInput } from "@revo/contracts";
import { Hono } from "hono";
import * as z from "zod/mini";
import type { AppEnv } from "../../env";
import { ApiError } from "../../lib/errors";
import { parseBody } from "../../lib/validation";
import { rateLimit } from "../../middleware/rate-limit";
import { callerOf, requireCaller } from "../../middleware/session";
import { report } from "./service";

const appealInput = z.object({
  text: z.string().check(z.trim(), z.minLength(10, "appeal.short"), z.maxLength(1000, "appeal.long")),
});

/** Reports (anyone signed in) and appeals (a suspended person). ADR 0031. */
export const reportRoutes = new Hono<AppEnv>()
  .post("/reports", requireCaller, rateLimit("WRITE_LIMITER", "report"), async (c) => {
    await report(c.env, callerOf(c).accountId, await parseBody(c.req.raw, reportInput));
    return c.body(null, 204);
  })
  .get("/appeals/mine", requireCaller, async (c) =>
    c.json({ appeal: await c.env.MODERATION.myAppeal(callerOf(c).accountId) }),
  )
  .post("/appeals", requireCaller, rateLimit("WRITE_LIMITER", "appeal"), async (c) => {
    const me = callerOf(c).accountId;
    if (!(await c.env.MODERATION.suspendedUntil(me))) throw ApiError.conflict("appeal.notSuspended");
    const { text } = await parseBody(c.req.raw, appealInput);
    if ((await c.env.MODERATION.appeal(me, text)) === "open") throw ApiError.conflict("appeal.open");
    return c.body(null, 204);
  });
