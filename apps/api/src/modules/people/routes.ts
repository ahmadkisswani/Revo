import { deleteNote, listNotes, setNote } from "./notes";
import { hideSuggestion, suggestions } from "./suggestions";
import { sharedCache } from "../../lib/edge-cache";
import { photoCdnUrl, variantBucket } from "../../lib/photos";
import { noteInput, updateDetailsInput, updateProfileInput } from "@revo/contracts";
import { Hono, type Context } from "hono";
import type { AppEnv, Env } from "../../env";
import { ApiError } from "../../lib/errors";
import { screen, screenPhotos } from "../../lib/moderation";
import { parseBody } from "../../lib/validation";
import { rateLimit } from "../../middleware/rate-limit";
import { callerOf, requireCaller } from "../../middleware/session";
import { relayOutbox, relaySoon } from "../../lib/outbox";
import { photoStore, readPhoto } from "../../lib/photos";
import {
  setBlock,
  avatarPhotoId,
  findById,
  findByUsername,
  listFollows,
  profileFor,
  removeAvatar,
  setAvatar,
  searchPeople,
  setFollow,
  updateProfile,
  listBlocked,
} from "./service";
import { downloadGooglePhoto, googlePhotoUrl } from "../auth/google";
import { getDetails, updateDetails } from "./details";
import { exportMyData } from "./export";

export const peopleRoutes = new Hono<AppEnv>()
  .use(requireCaller)
  .get("/me", async (c) => {
    const profile = await findById(c.env, callerOf(c).accountId);
    if (!profile) throw ApiError.notFound("Your profile is still being set up. Try again in a moment.");
    return c.json({ ...profile, postsCount: await postsCount(c.env, profile.id) });
  })
  .patch("/me", rateLimit("WRITE_LIMITER", "profile"), async (c) => {
    const input = await parseBody(c.req.raw, updateProfileInput);
    await screen(c, input.displayName, input.bio);
    const profile = await updateProfile(c.env, callerOf(c).accountId, input);
    relaySoon(c, "PEOPLE_DB");
    return c.json(profile);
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
    await screen(c, text);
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
    if (input.city) await screen(c, input.city);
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
    await screenPhotos(c, [photo]);
    return c.json(await setAvatar(c.env, photoStore(c.env), me, photo));
  })
  .put("/me/avatar", rateLimit("WRITE_LIMITER", "avatar"), async (c) => {
    const photo = await readPhoto(c.req.raw);
    await screenPhotos(c, [photo]);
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
  .get("/search", async (c) => c.json(await searchPeople(c.env, (c.req.query("q") ?? "").slice(0, 40))))
  .get("/id/:id", async (c) => {
    const profile = await profileFor(c.env, c.req.param("id"), callerOf(c).accountId);
    return c.json({ ...profile, postsCount: await postsCount(c.env, profile.id) });
  })
  .get("/id/:id/followers", async (c) =>
    c.json(await listFollows(c.env, c.req.param("id"), "followers", c.req.query("cursor") || undefined)),
  )
  .get("/id/:id/following", async (c) =>
    c.json(await listFollows(c.env, c.req.param("id"), "following", c.req.query("cursor") || undefined)),
  )
  .put("/id/:id/follow", rateLimit("WRITE_LIMITER", "follow"), async (c) => follow(c, true))
  .delete("/id/:id/follow", rateLimit("WRITE_LIMITER", "follow"), async (c) => follow(c, false))
  .put("/id/:id/block", rateLimit("WRITE_LIMITER", "block"), async (c) => block(c, true))
  .delete("/id/:id/block", rateLimit("WRITE_LIMITER", "block"), async (c) => block(c, false))
  .get("/:username", async (c) => c.json(await findByUsername(c.env, c.req.param("username"))));

async function block(c: Context<AppEnv>, blocking: boolean) {
  const eventIds = await setBlock(c.env, callerOf(c).accountId, c.req.param("id")!, blocking);
  c.executionCtx.waitUntil(relayOutbox(c.env, "PEOPLE_DB", eventIds).catch(() => undefined));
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
  const id = c.req.param("id");
  // Which photo is someone's avatar, kept 5 minutes so most avatars skip the database trip.
  const { photoId, onCdn } = await sharedCache(
    c.env,
    // `v` changes when the person picks a new picture, so the new one shows at once.
    `avatars/v1/${encodeURIComponent(id)}?v=${encodeURIComponent(c.req.query("v") ?? "")}`,
    300,
    async () => {
      const photoId = await avatarPhotoId(c.env, id);
      // Whether the small copy is already on the photo domain; if not, the Worker makes it.
      const onCdn = !!photoId && !!(await variantBucket(c.env).head(`variants/${photoId}/320.webp`));
      return { photoId, onCdn };
    },
    (work) => c.executionCtx.waitUntil(work),
  );
  const cache = { "Cache-Control": "public, max-age=300" };
  if (!photoId) return new Response(null, { status: 404, headers: cache });
  // 320 px is sharp enough for every avatar size on a phone screen. With a photo domain the
  // browser goes straight there; a copy not made yet comes through the Worker once.
  const cdn = photoCdnUrl(c.env);
  // `direct=1` is the app's second try when the photo domain didn't work: always the Worker.
  const useCdn = cdn && onCdn && !c.req.query("direct");
  const location = useCdn ? `${cdn}/variants/${photoId}/320.webp` : `/api/v1/photos/${photoId}?w=320`;
  return new Response(null, { status: 302, headers: { ...cache, Location: location } });
});

/** How many posts someone has (outside groups). One indexed count (idx_posts_author). */
async function postsCount(env: Env, accountId: string): Promise<number> {
  const row = await env.POSTS_DB.prepare(
    "SELECT COUNT(*) AS n FROM posts WHERE author_id = ? AND deleted_at IS NULL AND group_id IS NULL",
  )
    .bind(accountId)
    .first<{ n: number }>();
  return row?.n ?? 0;
}
