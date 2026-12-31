import { Hono } from "hono";
import type { AppEnv } from "../../env";
import { publicConfig } from "./service";

/** GET /api/v1/config — public, no session: company name, contact email and Revo's addresses (ADR 0084). */
export const configRoutes = new Hono<AppEnv>().get("/", (c) =>
  c.json(publicConfig(c.env, c.req.url), 200, { "Cache-Control": "public, max-age=300" }),
);
