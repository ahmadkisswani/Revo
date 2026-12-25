import { deleteNote, listNotes, setNote } from "./notes";
import { hideSuggestion, suggestions } from "./suggestions";
import {
  noteInput,
  publicLinksInput,
  TAB_HEADER,
  updateDetailsInput,
  updateProfileInput,
} from "@revo/contracts";
import { Hono, type Context } from "hono";
import type { AppEnv } from "../../env";
import { screen, screenPhotos } from "../../lib/moderation";
import { parseBody } from "../../lib/validation";
import { rateLimit } from "../../middleware/rate-limit";
import { callerOf, requireCaller } from "../../middleware/session";
import { relayOutbox, relaySoon } from "../../lib/outbox";
import { photoStore, readPhoto } from "../../lib/photos";
import {
  setBlock,
  avatarLocation,
  findByUsername,
  listFollows,
  myProfile,
  profilePage,
  removeAvatar,
  setAvatar,
  searchPeople,
  setFollow,
  updateProfile,
  listBlocked,
} from "./service";
import { downloadGooglePhoto, googlePhotoUrl } from "../auth/google";
import { signal, tabOf } from "../live/hub";
import { getDetails, updateDetails } from "./details";
import { exportMyData } from "./export";
import { getPublicLinks, setPublicLinks } from "./public-links";

export const peopleRoutes = new Hono<AppEnv>()
  .use(requireCaller)
  .get("/me", async (c) => c.json(await myProfile(c.env, callerOf(c).accountId)))
  .patch("/me", rateLimit("WRITE_LIMITER", "profile"), async (c) => {
    const input = await parseBody(c.req.raw, updateProfileInput);
    await screen(c, "person", input.displayName, input.bio);
    const profile = await updateProfile(c.env, callerOf(c).accountId, input);
    relaySoon(c, "PEOPLE_DB");
    return c.json(profile);
  })
  // Public links (ADR 0073): may people without Revo open my shared posts, listings and profile?
  .get("/me/public-links", async (c) => c.json(await getPublicLinks(c.env, callerOf(c).accountId)))
  .put("/me/public-links", rateLimit("WRITE_LIMITER", "public-links"), async (c) => {
    const input = await parseBody(c.req.raw, publicLinksInput);
    return c.json(await setPublicLinks(c.env, callerOf(c).accountId, input.allowed));
  })
  .get("/me/blocked", async (c) => c.json({ people: await listBlocked(c.env, callerOf(c).accountId) }))
  // Download my data (ADR 0042): one JSON file, only your own, no secrets.
  .get("/me/export", rateLimit("WRITE_LIMITER", "export"), async (c) => {
    const data = await exportMyData(c.env, callerOf(c).accountId);
    const day = new Date().toISOString().slice(0, 10);
    return c.body(JSON.stringify(data, null, 2), 200, {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="revo-data-${day}.json"`,
      "Cache-Control": "no-store",
    });
  })
  // "About you" (ADR 0039): private, only ever to their owner.
  // Car notes (ADR 0049): one short line for 24 hours. Before /:id routes.
  .get("/notes", async (c) => c.json({ notes: await listNotes(c.env, callerOf(c).accountId) }))
  .put("/me/note", rateLimit("WRITE_LIMITER", "note"), async (c) => {
    const { text } = await parseBody(c.req.raw, noteInput);
    await screen(c, "note", text);
    return c.json(await setNote(c.env, callerOf(c).accountId, text));
  })
  .delete("/me/note", async (c) => {
    await deleteNote(c.env, callerOf(c).accountId);
    return c.body(null, 204);
  })
  .get("/me/details", async (c) => c.json(await getDetails(c.env, callerOf(c).accountId, c.req.raw)))
  .put("/me/details", rateLimit("WRITE_LIMITER", "profile"), async (c) => {
    const input = await parseBody(c.req.raw, updateDetailsInput);
    // The city is the only free text; it goes through the same word checks as a bio.
    if (input.city) await screen(c, "person", input.city);
    return c.json(await updateDetails(c.env, callerOf(c).accountId, input, c.req.raw));
  })
  // "Use your Google photo" (ADR 0039): offered, previewed, applied only when asked.
  .get("/me/google-photo", async (c) =>
    c.json({ available: !!(await googlePhotoUrl(c.env, callerOf(c).accountId)) }),
  )
  .get("/me/google-photo/image", async (c) => {
    const photo = await downloadGooglePhoto(c.env, callerOf(c).accountId);
    return c.body(photo.bytes, 200, { "Content-Type": photo.type, "Cache-Control": "private, max-age=300" });
  })
  .post("/me/avatar/google", rateLimit("WRITE_LIMITER", "avatar"), async (c) => {
    const me = callerOf(c).accountId;
    const photo = await downloadGooglePhoto(c.env, me);
    await screenPhotos(c, "person", [photo]);
    return c.json(await setAvatar(c.env, photoStore(c.env), me, photo));
  })
  .put("/me/avatar", rateLimit("WRITE_LIMITER", "avatar"), async (c) => {
    const photo = await readPhoto(c.req.raw);
    await screenPhotos(c, "person", [photo]);
    return c.json(await setAvatar(c.env, photoStore(c.env), callerOf(c).accountId, photo));
  })
  .delete("/me/avatar", rateLimit("WRITE_LIMITER", "avatar"), async (c) =>
    c.json(await removeAvatar(c.env, photoStore(c.env), callerOf(c).accountId)),
  )
  .put("/suggestions/:id/hide", rateLimit("WRITE_LIMITER", "suggestion-hide"), async (c) => {
    await hideSuggestion(c.env, callerOf(c).accountId, c.req.param("id"));
    return c.body(null, 204);
  })
  .get("/suggestions", async (c) => {
    const limit = Math.min(20, Math.max(1, Number(c.req.query("limit")) || 10));
    const wait = (work: Promise<unknown>) => c.executionCtx.waitUntil(work);
    return c.json({ people: await suggestions(c.env, callerOf(c).accountId, wait, limit) });
  })
  .get("/search", async (c) =>
    c.json(await searchPeople(c.env, callerOf(c).accountId, (c.req.query("q") ?? "").slice(0, 40))),
  )
  .get("/id/:id", async (c) => c.json(await profilePage(c.env, c.req.param("id"), callerOf(c).accountId)))
  .get("/id/:id/followers", async (c) =>
    c.json(
      await listFollows(c.env, c.req.param("id"), "followers", callerOf(c).accountId, c.req.query("cursor")),
    ),
  )
  .get("/id/:id/following", async (c) =>
    c.json(
      await listFollows(c.env, c.req.param("id"), "following", callerOf(c).accountId, c.req.query("cursor")),
    ),
  )
  .put("/id/:id/follow", rateLimit("WRITE_LIMITER", "follow"), async (c) => follow(c, true))
  .delete("/id/:id/follow", rateLimit("WRITE_LIMITER", "follow"), async (c) => follow(c, false))
  .put("/id/:id/block", rateLimit("WRITE_LIMITER", "block"), async (c) => block(c, true))
  .delete("/id/:id/block", rateLimit("WRITE_LIMITER", "block"), async (c) => block(c, false))
  .get("/:username", async (c) =>
    c.json(await findByUsername(c.env, c.req.param("username"), callerOf(c).accountId)),
  );

async function block(c: Context<AppEnv>, blocking: boolean) {
  const me = callerOf(c).accountId;
  const eventIds = await setBlock(c.env, me, c.req.param("id")!, blocking);
  c.executionCtx.waitUntil(relayOutbox(c.env, "PEOPLE_DB", eventIds).catch(() => undefined));
  // Your other windows and devices remove what they show of this person at once (ADR 0069).
  if (blocking)
    c.executionCtx.waitUntil(
      signal(c.env, me, { type: "blocked", accountId: c.req.param("id")! }, tabOf(c.req.header(TAB_HEADER))),
    );
  return c.json({ blockedByMe: blocking });
}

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

/**
 * GET /api/v1/avatars/:id — anyone's profile picture by account id, so every place that shows a
 * name can show the face without knowing the photo id. Sends the browser to the photo itself
 * (cached for a year, small copy); answers 404 when there is none. Rechecked every 5 minutes.
 */
export const avatarRoutes = new Hono<AppEnv>().get("/:id", async (c) => {
  const location = await avatarLocation(c.env, c.req.param("id"), {
    // `v` changes when the person picks a new picture, so the new one shows at once.
    version: c.req.query("v") ?? "",
    // `direct=1` is the app's second try when the photo domain didn't work: always the Worker.
    direct: !!c.req.query("direct"),
    wait: (work) => c.executionCtx.waitUntil(work),
  });
  const cache = { "Cache-Control": "public, max-age=300" };
  if (!location) return new Response(null, { status: 404, headers: cache });
  return new Response(null, { status: 302, headers: { ...cache, Location: location } });
});
