import { groupInput, groupUpdateInput } from "@revo/contracts";
import { Hono } from "hono";
import type { AppEnv } from "../../env";
import { ApiError } from "../../lib/errors";
import { screen, screenPhotos } from "../../lib/moderation";
import { photoStore, readPhoto } from "../../lib/photos";
import { parseBody } from "../../lib/validation";
import { rateLimit } from "../../middleware/rate-limit";
import { callerOf, requireCaller } from "../../middleware/session";
import { groupPosts } from "../posts/service";
import { tellAfterModeration, tellModeratorsIfAsked } from "./alerts";
import {
  createGroup,
  deleteGroup,
  discoverGroups,
  getGroup,
  joinGroup,
  leaveGroup,
  listMembers,
  moderate,
  myGroups,
  updateGroup,
  type ModAction,
} from "./service";

const ACTIONS: ModAction[] = [
  "approve",
  "reject",
  "invite",
  "remove",
  "ban",
  "unban",
  "mute",
  "unmute",
  "moderator",
  "member",
  "owner",
];

/** /api/v1/groups — car clubs and interest groups (ADR 0030). */
export const groupRoutes = new Hono<AppEnv>()
  .use(requireCaller)
  .get("/", async (c) =>
    c.json({ groups: await discoverGroups(c.env, callerOf(c).accountId, c.req.query("q")?.slice(0, 60)) }),
  )
  .get("/mine", async (c) => c.json({ groups: await myGroups(c.env, callerOf(c).accountId) }))
  .post("/", rateLimit("WRITE_LIMITER", "group"), async (c) => {
    const input = await parseBody(c.req.raw, groupInput);
    // The same rules as everywhere: bad words and racism are stopped (ADR 0016).
    await screen(c, "group", input.name, input.about, input.rules, input.make, input.model);
    return c.json(await createGroup(c.env, callerOf(c).accountId, input), 201);
  })
  .get("/:id", async (c) => c.json(await getGroup(c.env, callerOf(c).accountId, c.req.param("id"))))
  .patch("/:id", rateLimit("WRITE_LIMITER", "group"), async (c) => {
    const input = await parseBody(c.req.raw, groupUpdateInput);
    await screen(c, "group", input.name, input.about, input.rules, input.make, input.model);
    return c.json(await updateGroup(c.env, callerOf(c).accountId, c.req.param("id"), input));
  })
  .put("/:id/photo", rateLimit("WRITE_LIMITER", "group"), async (c) => {
    const me = callerOf(c).accountId;
    const id = c.req.param("id");
    await updateGroup(c.env, me, id, {}); // moderators only (others: not found)
    const photo = await readPhoto(c.req.raw);
    await screenPhotos(c, "group", [photo]);
    const photoId = await photoStore(c.env).put(photo.bytes, photo.type);
    return c.json(await updateGroup(c.env, me, id, {}, photoId));
  })
  .delete("/:id/photo", rateLimit("WRITE_LIMITER", "group"), async (c) =>
    c.json(await updateGroup(c.env, callerOf(c).accountId, c.req.param("id"), {}, null)),
  )
  .delete("/:id", async (c) => {
    await deleteGroup(c.env, callerOf(c).accountId, c.req.param("id"));
    return c.body(null, 204);
  })
  .post("/:id/join", rateLimit("WRITE_LIMITER", "group-join"), async (c) => {
    const me = callerOf(c).accountId;
    const group = await joinGroup(c.env, me, c.req.param("id"));
    // A request to a private group tells the owner and moderators (ADR 0032).
    c.executionCtx.waitUntil(tellModeratorsIfAsked(c.env, group, callerOf(c)));
    return c.json(group);
  })
  .post("/:id/leave", async (c) => {
    await leaveGroup(c.env, callerOf(c).accountId, c.req.param("id"));
    return c.body(null, 204);
  })
  .get("/:id/members", async (c) => {
    const which = c.req.query("which");
    const list = which === "pending" || which === "banned" ? which : "active";
    return c.json({ members: await listMembers(c.env, callerOf(c).accountId, c.req.param("id"), list) });
  })
  .post("/:id/members/:accountId", rateLimit("WRITE_LIMITER", "group-mod"), async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { action?: string; hours?: number };
    const action = ACTIONS.find((a) => a === body.action);
    if (!action) throw ApiError.validation({ action: "group.action" });
    await moderate(
      c.env,
      callerOf(c).accountId,
      c.req.param("id"),
      c.req.param("accountId"),
      action,
      Number(body.hours) || 24,
    );
    c.executionCtx.waitUntil(
      tellAfterModeration(c.env, c.req.param("id"), callerOf(c), c.req.param("accountId"), action),
    );
    return c.body(null, 204);
  })
  .get("/:id/posts", async (c) =>
    c.json(
      await groupPosts(c.env, callerOf(c).accountId, c.req.param("id"), c.req.query("cursor") || undefined),
    ),
  );
