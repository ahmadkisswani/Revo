import { purgeNow } from "../auth/purge";
import { Hono } from "hono";
import type { AppEnv } from "../../env";
import { sharedCache } from "../../lib/edge-cache";
import { callerOf, requireCaller } from "../../middleware/session";
import { parseBody } from "../../lib/validation";
import { checkReported } from "../reports/service";
import { decideAppeal, decideReport, decisionLog, overview, suspendAccount, undoDecision } from "./service";
import { addAdmin, listAdmins, removeAdmin } from "./roles";
import { requireAdmin, requireSuper } from "../../middleware/admin";
import { REPORT_KINDS, TIME_ZONE_HEADER, isTimeZone } from "@revo/contracts";
import * as z from "zod/mini";

/** /api/v1/admin — the admin dashboard (ADR 0025). */
export const adminRoutes = new Hono<AppEnv>()
  .use(requireCaller, requireAdmin)
  // Runs the deletions that are due now (the nightly job does the same; ADR 0043). In local
  // development only, `force` deletes one account that asked to be deleted without waiting.
  // Admins (ADR 0048): only the super admin adds or removes them.
  .get("/admins", requireSuper, async (c) => c.json({ admins: await listAdmins(c.env) }))
  .post("/admins", requireSuper, async (c) => {
    const { email } = await parseBody(
      c.req.raw,
      z.object({ email: z.string().check(z.trim(), z.minLength(3), z.maxLength(254)) }),
    );
    const added = await addAdmin(c.env, callerOf(c).accountId, email, (id) =>
      c.env.ALERTS.notify([id], { kind: "admin", url: "/admin", extra: "added" }),
    );
    return c.json(added, 201);
  })
  .delete("/admins/:id", requireSuper, async (c) => {
    await removeAdmin(c.env, c.req.param("id"));
    return c.body(null, 204);
  })
  .post("/purge-accounts", requireSuper, async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { force?: unknown };
    const force = typeof body.force === "string" ? body.force : undefined;
    return c.json(await purgeNow(c.env, force));
  })
  .get("/overview", async (c) =>
    c.json(
      await sharedCache(
        c.env,
        "admin/v2/overview",
        300,
        () => overview(c.env),
        (w) => c.executionCtx.waitUntil(w),
      ),
      200,
      {
        "Cache-Control": "private, no-store",
      },
    ),
  )
  // ---- The AI's decisions (ADR 0067): a read-only log for admins.
  .get("/reports", async (c) =>
    c.json(
      // "Today" is the admin's own day: the app sends its time zone (as for Alerts, ADR 0055).
      await decisionLog(
        c.env,
        c.get("adminRole")!,
        isTimeZone(c.req.header(TIME_ZONE_HEADER)) ? c.req.header(TIME_ZONE_HEADER) : undefined,
      ),
      200,
      { "Cache-Control": "private, no-store" },
    ),
  )
  // Runs the AI now (it also runs every few minutes on its own).
  .post("/reports/check", async (c) => c.json(await checkReported(c.env)))
  // ---- Emergency only, super admin only (ADR 0067). Admins can't act on cases: the AI decides.
  .post("/decisions/:id/undo", requireSuper, async (c) => {
    await undoDecision(c.env, callerOf(c).accountId, c.req.param("id"));
    return c.body(null, 204);
  })
  .post("/reports/decide", requireSuper, async (c) => {
    await decideReport(c.env, callerOf(c).accountId, await parseBody(c.req.raw, decideInput));
    return c.body(null, 204);
  })
  .post("/suspend", requireSuper, async (c) => {
    const { accountId, days } = await parseBody(c.req.raw, suspendInput);
    await suspendAccount(c.env, { id: callerOf(c).accountId, role: c.get("adminRole")! }, accountId, days);
    return c.body(null, 204);
  })
  .post("/appeals/:id", requireSuper, async (c) => {
    const { accept } = await parseBody(c.req.raw, z.object({ accept: z.boolean() }));
    await decideAppeal(c.env, callerOf(c).accountId, c.req.param("id"), accept, (w) =>
      c.executionCtx.waitUntil(w),
    );
    return c.body(null, 204);
  });

const decideInput = z.object({
  kind: z.enum(REPORT_KINDS),
  targetId: z.string().check(z.minLength(1), z.maxLength(64)),
  parentId: z.optional(z.nullable(z.string().check(z.maxLength(64)))),
  action: z.enum(["remove", "dismiss"]),
});
/** days = 0 means for good. */
const suspendInput = z.object({
  accountId: z.string().check(z.minLength(1), z.maxLength(64)),
  days: z.number().check(z.int(), z.gte(0), z.lte(365)),
});
