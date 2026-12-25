import { carInput, updateCarInput } from "@revo/contracts";
import { Hono } from "hono";
import type { AppEnv } from "../../env";
import { ApiError } from "../../lib/errors";
import { relayOutbox } from "../../lib/outbox";
import { screen, screenPhotos } from "../../lib/moderation";
import { parseBody } from "../../lib/validation";
import { rateLimit } from "../../middleware/rate-limit";
import { callerOf, requireCaller } from "../../middleware/session";
import { photoAtWidth, photoStore, readPhoto, servedWidth } from "../../lib/photos";
import { addCar, getCar, listCars, removeCar, setPhoto, updateCar } from "./service";
import { decodeVin } from "./vin";

export const garageRoutes = new Hono<AppEnv>()
  .use(requireCaller)
  .get("/me", async (c) => c.json(await listCars(c.env, callerOf(c).accountId)))
  .get("/people/:accountId", async (c) =>
    c.json(await listCars(c.env, c.req.param("accountId"), callerOf(c).accountId)),
  )
  .get("/vin/:vin", rateLimit("WRITE_LIMITER", "vin"), async (c) =>
    c.json(await decodeVin(c.req.param("vin"))),
  )
  .post("/cars", rateLimit("WRITE_LIMITER", "car"), async (c) => {
    const input = await parseBody(c.req.raw, carInput);
    await screen(c, "car", input.make, input.model, input.nickname);
    const caller = callerOf(c);
    const { car, eventId } = await addCar(c.env, caller.accountId, input, caller.displayName);
    c.executionCtx.waitUntil(relayOutbox(c.env, "GARAGE_DB", [eventId]).catch(() => undefined));
    return c.json(car, 201);
  })
  .get("/cars/:id", async (c) => c.json(await getCar(c.env, c.req.param("id"), callerOf(c).accountId)))
  .patch("/cars/:id", rateLimit("WRITE_LIMITER", "car"), async (c) => {
    const input = await parseBody(c.req.raw, updateCarInput);
    await screen(c, "car", input.make, input.model, input.nickname);
    return c.json(await updateCar(c.env, callerOf(c).accountId, c.req.param("id"), input));
  })
  .delete("/cars/:id", rateLimit("WRITE_LIMITER", "car"), async (c) => {
    await removeCar(c.env, photoStore(c.env), callerOf(c).accountId, c.req.param("id"));
    return c.body(null, 204);
  })
  /** The body is the image itself (already resized and stripped of location data by the app). */
  .put("/cars/:id/photo", rateLimit("WRITE_LIMITER", "photo"), async (c) => {
    const photo = await readPhoto(c.req.raw);
    await screenPhotos(c, "car", [photo]);
    return c.json(await setPhoto(c.env, photoStore(c.env), callerOf(c).accountId, c.req.param("id"), photo));
  });

/**
 * Photos are public and never change (a new photo gets a new id), so browsers keep them for a year,
 * and Cloudflare's edge cache keeps a copy near the viewer so most views never reach R2 or KV.
 * `?w=` asks for a smaller copy (one of PHOTO_WIDTHS).
 */
export const photoRoutes = new Hono<AppEnv>().get("/:id", async (c) => {
  const id = c.req.param("id");
  if (!/^[0-9a-f-]{36}$/.test(id)) throw ApiError.notFound("No such photo");
  const width = servedWidth(c.req.query("w"), !!c.env.IMAGES);

  const cache = typeof caches === "undefined" ? null : await caches.open("photos");
  const cacheKey = new Request(
    new URL(`/api/v1/photos/${id}${width ? `?w=${width}` : ""}`, c.req.url).toString(),
  );
  const cached = await cache?.match(cacheKey);
  if (cached) return cached;

  const background = (work: Promise<unknown>) => c.executionCtx.waitUntil(work.catch(() => undefined));
  const photo = width
    ? await photoAtWidth(c.env, id, width, background)
    : await photoStore(c.env)
        .get(id)
        .then((found) => found && { body: found.bytes, type: found.type });
  if (!photo) throw ApiError.notFound("No such photo");
  if (photo === "unavailable") {
    return new Response(null, { status: 503, headers: { "Retry-After": "5", "Cache-Control": "no-store" } });
  }

  const response = new Response(photo.body, {
    headers: {
      "Content-Type": photo.type,
      "Cache-Control": "public, max-age=31536000, immutable",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "X-Content-Type-Options": "nosniff",
    },
  });
  if (cache) background(cache.put(cacheKey, response.clone()));
  return response;
});
