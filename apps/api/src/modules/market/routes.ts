import { requireBirthYear } from "../people/details";
import { listingInput, messageInput, PART_TYPES, type PartType, updateListingInput } from "@revo/contracts";
import { Hono } from "hono";
import type { AppEnv } from "../../env";
import { relaySoon } from "../../lib/outbox";
import { photoStore, readPhoto } from "../../lib/photos";
import { screen, screenPhotos } from "../../lib/moderation";
import { parseBody } from "../../lib/validation";
import { signal } from "../live/hub";
import { rateLimit } from "../../middleware/rate-limit";
import { callerOf, requireCaller } from "../../middleware/session";
import {
  addListingPhoto,
  activeListingsBy,
  browseListingsFor,
  closeListing,
  createListing,
  listingFor,
  listingTexts,
  listConversations,
  messageSeller,
  myListings,
  readMessages,
  removeListingPhoto,
  reply,
  unreadCount,
  updateListing,
  savedListings,
  setListingSaved,
} from "./service";

export const marketRoutes = new Hono<AppEnv>()
  .use(requireCaller)
  .get("/listings", async (c) => {
    const kind = c.req.query("kind");
    const category = c.req.query("category");
    const partType = c.req.query("partType");
    const filters = {
      kind: kind === "sale" || kind === "rent" ? kind : undefined,
      category: category === "car" || category === "part" ? category : undefined,
      partType: (PART_TYPES as readonly string[]).includes(partType ?? "")
        ? (partType as PartType)
        : undefined,
      q: c.req.query("q")?.slice(0, 80).trim().toLowerCase() || undefined,
      make: c.req.query("make")?.trim().toLowerCase() || undefined,
      cursor: c.req.query("cursor") || undefined,
    } as const;
    const wait = (work: Promise<unknown>) => c.executionCtx.waitUntil(work);
    return c.json(await browseListingsFor(c.env, callerOf(c).accountId, filters, c.req.query("v"), wait));
  })
  .post("/listings", rateLimit("WRITE_LIMITER", "listing"), async (c) => {
    const input = await parseBody(c.req.raw, listingInput);
    // Selling needs a birth year; asked once, here (ADR 0039).
    await requireBirthYear(c.env, callerOf(c).accountId);
    await screen(c, "listing", ...listingTexts(input));
    const listing = await createListing(c.env, callerOf(c), input);
    relaySoon(c, "MARKET_DB");
    return c.json(listing, 201);
  })
  .get("/listings/mine", async (c) => c.json(await myListings(c.env, callerOf(c).accountId)))
  .get("/people/:accountId/listings", async (c) =>
    c.json(await activeListingsBy(c.env, c.req.param("accountId"), callerOf(c).accountId)),
  )
  // Saved listings (bookmarks), private to me.
  .get("/saved", async (c) => c.json({ listings: await savedListings(c.env, callerOf(c).accountId) }))
  .put("/listings/:id/save", rateLimit("WRITE_LIMITER", "save"), async (c) =>
    c.json(await setListingSaved(c.env, callerOf(c).accountId, c.req.param("id"), true)),
  )
  .delete("/listings/:id/save", rateLimit("WRITE_LIMITER", "save"), async (c) =>
    c.json(await setListingSaved(c.env, callerOf(c).accountId, c.req.param("id"), false)),
  )
  .get("/listings/:id", async (c) =>
    c.json(await listingFor(c.env, callerOf(c).accountId, c.req.param("id"))),
  )
  .patch("/listings/:id", rateLimit("WRITE_LIMITER", "listing"), async (c) => {
    const input = await parseBody(c.req.raw, updateListingInput);
    await screen(c, "listing", input.city, input.description);
    const listing = await updateListing(c.env, callerOf(c).accountId, c.req.param("id"), input);
    relaySoon(c, "MARKET_DB");
    return c.json(listing);
  })
  .post("/listings/:id/close", rateLimit("WRITE_LIMITER", "listing"), async (c) => {
    await closeListing(c.env, callerOf(c).accountId, c.req.param("id"));
    relaySoon(c, "MARKET_DB");
    return c.body(null, 204);
  })
  .post("/listings/:id/messages", rateLimit("WRITE_LIMITER", "message"), async (c) => {
    const { body } = await parseBody(c.req.raw, messageInput);
    await screen(c, "message", body);
    const conversation = await messageSeller(c.env, callerOf(c), c.req.param("id"), body);
    // The seller's open app windows show it at once.
    c.executionCtx.waitUntil(
      signal(c.env, conversation.with.id, { type: "message", conversationId: conversation.id }),
    );
    return c.json(conversation, 201);
  })
  .post("/listings/:id/photos", rateLimit("WRITE_LIMITER", "photo"), async (c) => {
    const photo = await readPhoto(c.req.raw);
    await screenPhotos(c, "listing", [photo]);
    return c.json(
      await addListingPhoto(c.env, photoStore(c.env), callerOf(c).accountId, c.req.param("id"), photo),
      201,
    );
  })
  .delete("/listings/:id/photos/:photoId", rateLimit("WRITE_LIMITER", "photo"), async (c) =>
    c.json(
      await removeListingPhoto(
        c.env,
        photoStore(c.env),
        callerOf(c).accountId,
        c.req.param("id"),
        c.req.param("photoId"),
      ),
    ),
  )
  .get("/conversations", async (c) => c.json(await listConversations(c.env, callerOf(c).accountId)))
  .get("/conversations/unread", async (c) =>
    c.json({ count: await unreadCount(c.env, callerOf(c).accountId) }),
  )
  .get("/conversations/:id/messages", async (c) =>
    c.json(await readMessages(c.env, callerOf(c), c.req.param("id"), c.req.query("after") || undefined)),
  )
  .post("/conversations/:id/messages", rateLimit("WRITE_LIMITER", "message"), async (c) => {
    const { body } = await parseBody(c.req.raw, messageInput);
    await screen(c, "message", body);
    const { message, recipientId } = await reply(c.env, callerOf(c), c.req.param("id"), body);
    c.executionCtx.waitUntil(
      signal(c.env, recipientId, { type: "message", conversationId: c.req.param("id") }),
    );
    return c.json(message, 201);
  });
