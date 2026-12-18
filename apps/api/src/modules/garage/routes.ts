import { carInput, updateCarInput } from "@revo/contracts";
import { Hono } from "hono";
import type { AppEnv } from "../../env";
import { ApiError } from "../../lib/errors";
import { relayOutbox } from "../../lib/outbox";
import { parseBody } from "../../lib/validation";
import { rateLimit } from "../../middleware/rate-limit";
import { callerOf, requireCaller } from "../../middleware/session";
import { kvPhotoStore, readPhoto } from "../../lib/photos";
import { addCar, getCar, listCars, removeCar, setPhoto, updateCar } from "./service";
import { decodeVin } from "./vin";

export const garageRoutes = new Hono<AppEnv>()
  .use(requireCaller)
  .get("/me", async (c) => c.json(await listCars(c.env, callerOf(c).accountId)))
  .get("/people/:accountId", async (c) => c.json(await listCars(c.env, c.req.param("accountId"))))
  .get("/vin/:vin", rateLimit("WRITE_LIMITER", "vin"), async (c) =>
    c.json(await decodeVin(c.req.param("vin"))),
  )
  .post("/cars", rateLimit("WRITE_LIMITER", "car"), async (c) => {
    const input = await parseBody(c.req.raw, carInput);
    const caller = callerOf(c);
    const { car, eventId } = await addCar(c.env, caller.accountId, input, caller.displayName);
    c.executionCtx.waitUntil(relayOutbox(c.env, "GARAGE_DB", [eventId]).catch(() => undefined));
    return c.json(car, 201);
  })
  .get("/cars/:id", async (c) => c.json(await getCar(c.env, c.req.param("id"))))
  .patch("/cars/:id", rateLimit("WRITE_LIMITER", "car"), async (c) => {
    const input = await parseBody(c.req.raw, updateCarInput);
    return c.json(await updateCar(c.env, callerOf(c).accountId, c.req.param("id"), input));
  })
  .delete("/cars/:id", rateLimit("WRITE_LIMITER", "car"), async (c) => {
    await removeCar(c.env, kvPhotoStore(c.env.PHOTOS), callerOf(c).accountId, c.req.param("id"));
    return c.body(null, 204);
  })
  /** The body is the image itself (already resized and stripped of location data by the app). */
  .put("/cars/:id/photo", rateLimit("WRITE_LIMITER", "photo"), async (c) => {
    const photo = await readPhoto(c.req.raw);
    return c.json(
      await setPhoto(c.env, kvPhotoStore(c.env.PHOTOS), callerOf(c).accountId, c.req.param("id"), photo),
    );
  });

/** Photos are public and never change (a new photo gets a new id), so browsers keep them for a year. */
export const photoRoutes = new Hono<AppEnv>().get("/:id", async (c) => {
  const id = c.req.param("id");
  if (!/^[0-9a-f-]{36}$/.test(id)) throw ApiError.notFound("No such photo");
  const photo = await kvPhotoStore(c.env.PHOTOS).get(id);
  if (!photo) throw ApiError.notFound("No such photo");
  return c.body(photo.bytes, 200, {
    "Content-Type": photo.type,
    "Cache-Control": "public, max-age=31536000, immutable",
    "Content-Security-Policy": "default-src 'none'; sandbox",
  });
});
