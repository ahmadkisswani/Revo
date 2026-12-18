import { updateProfileInput } from "@revo/contracts";
import { Hono } from "hono";
import type { AppEnv } from "../../env";
import { ApiError } from "../../lib/errors";
import { parseBody } from "../../lib/validation";
import { rateLimit } from "../../middleware/rate-limit";
import { callerOf, requireCaller } from "../../middleware/session";
import { findById, findByUsername, updateProfile } from "./service";

export const peopleRoutes = new Hono<AppEnv>()
  .use(requireCaller)
  .get("/me", async (c) => {
    const profile = await findById(c.env, callerOf(c).accountId);
    if (!profile) throw ApiError.notFound("Your profile is still being set up. Try again in a moment.");
    return c.json(profile);
  })
  .patch("/me", rateLimit("WRITE_LIMITER", "profile"), async (c) => {
    const input = await parseBody(c.req.raw, updateProfileInput);
    return c.json(await updateProfile(c.env, callerOf(c).accountId, input));
  })
  .get("/:username", async (c) => c.json(await findByUsername(c.env, c.req.param("username"))));
