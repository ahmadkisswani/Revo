import { Hono } from "hono";
import type { AppEnv } from "../../env";
import { callerOf, requireCaller } from "../../middleware/session";
import { inboxBadge, inboxFor } from "./service";

/** /api/v1/inbox — chats and market chats in one list (ADR 0054). The old lists stay. */
export const inboxRoutes = new Hono<AppEnv>()
  .use(requireCaller)
  .get("/", async (c) => c.json(await inboxFor(c.env, callerOf(c).accountId)))
  .get("/badge", async (c) => c.json(await inboxBadge(c.env, callerOf(c).accountId)));
