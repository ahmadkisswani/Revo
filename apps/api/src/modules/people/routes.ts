import { updateProfileInput } from "@revo/contracts";
import { Hono, type Context } from "hono";
import type { AppEnv } from "../../env";
import { ApiError } from "../../lib/errors";
import { parseBody } from "../../lib/validation";
import { rateLimit } from "../../middleware/rate-limit";
import { callerOf, requireCaller } from "../../middleware/session";
import { relayOutbox } from "../../lib/outbox";
import {
  findById,
  findByUsername,
  listFollows,
  profileFor,
  searchPeople,
  setFollow,
  updateProfile,
} from "./service";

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
  .get("/search", async (c) => c.json(await searchPeople(c.env, (c.req.query("q") ?? "").slice(0, 40))))
  .get("/id/:id", async (c) => c.json(await profileFor(c.env, c.req.param("id"), callerOf(c).accountId)))
  .get("/id/:id/followers", async (c) =>
    c.json(await listFollows(c.env, c.req.param("id"), "followers", c.req.query("cursor") || undefined)),
  )
  .get("/id/:id/following", async (c) =>
    c.json(await listFollows(c.env, c.req.param("id"), "following", c.req.query("cursor") || undefined)),
  )
  .put("/id/:id/follow", rateLimit("WRITE_LIMITER", "follow"), async (c) => follow(c, true))
  .delete("/id/:id/follow", rateLimit("WRITE_LIMITER", "follow"), async (c) => follow(c, false))
  .get("/:username", async (c) => c.json(await findByUsername(c.env, c.req.param("username"))));

async function follow(c: Context<AppEnv>, following: boolean) {
  const caller = callerOf(c);
  const { state, eventId } = await setFollow(
    c.env,
    caller.accountId,
    c.req.param("id")!,
    following,
    caller.displayName,
  );
  c.executionCtx.waitUntil(relayOutbox(c.env, "PEOPLE_DB", [eventId]).catch(() => undefined));
  return c.json(state);
}
