import { MAX_CARS_PER_GARAGE, type Car, type CarInput, type UpdateCarInput } from "@revo/contracts";
import type { Env } from "../../env";
import type { CarAdded } from "../../events";
import { newId } from "../../lib/crypto";
import { ApiError } from "../../lib/errors";
import { nowIso } from "../../lib/time";
import type { PhotoStore, PhotoType } from "../../lib/photos";
import {
  carCountOfOwner,
  carRowById,
  carRowsOfOwner,
  insertCar,
  markCarRemoved,
  saveCarPhotoId,
  updateCarRow,
  type CarRow,
} from "./repository";

/** A car; with `me` (the person asking) it also says whether it is theirs (ADR 0054). */
export const toCar = (row: CarRow, me?: string): Car => ({
  id: row.id,
  ownerId: row.owner_id,
  make: row.make,
  model: row.model,
  year: row.year,
  nickname: row.nickname,
  photoUrl: row.photo_id ? `/api/v1/photos/${row.photo_id}` : null,
  createdAt: row.created_at,
  ...(me !== undefined ? { mine: row.owner_id === me } : {}),
});

export async function listCars(env: Env, ownerId: string, me: string = ownerId): Promise<Car[]> {
  return (await carRowsOfOwner(env, ownerId)).map((row) => toCar(row, me));
}

async function findRow(env: Env, carId: string): Promise<CarRow> {
  const row = await carRowById(env, carId);
  if (!row) throw ApiError.notFound("No such car");
  return row;
}

export async function getCar(env: Env, carId: string, me?: string): Promise<Car> {
  return toCar(await findRow(env, carId), me);
}

/** Only the owner may change a car; others get 404, so car ids cannot be probed. */
async function findOwned(env: Env, carId: string, ownerId: string): Promise<CarRow> {
  const row = await findRow(env, carId);
  if (row.owner_id !== ownerId) throw ApiError.notFound("No such car");
  return row;
}

export async function addCar(env: Env, ownerId: string, input: CarInput, ownerName?: string) {
  if ((await carCountOfOwner(env, ownerId)) >= MAX_CARS_PER_GARAGE) {
    throw ApiError.conflict(`A garage holds up to ${MAX_CARS_PER_GARAGE} cars`, { garage: "garage.full" });
  }

  const now = nowIso();
  const row: CarRow = {
    id: newId(),
    owner_id: ownerId,
    make: input.make,
    model: input.model,
    year: input.year,
    nickname: input.nickname ?? null,
    photo_id: null,
    created_at: now,
  };
  const event: CarAdded = {
    id: newId(),
    type: "car.added",
    version: 1,
    occurredAt: now,
    data: { carId: row.id, ownerId, make: row.make, model: row.model, year: row.year, ownerName },
  };
  // The car and its event are saved together or not at all.
  await insertCar(env, row, now, event);
  return { car: toCar(row, ownerId), eventId: event.id };
}

export async function updateCar(env: Env, ownerId: string, carId: string, input: UpdateCarInput) {
  await findOwned(env, carId, ownerId);
  const row = await updateCarRow(env, carId, {
    make: input.make ?? null,
    model: input.model ?? null,
    year: input.year ?? null,
    setNickname: "nickname" in input,
    nickname: input.nickname ?? null,
    at: nowIso(),
  });
  return toCar(row!, ownerId);
}

export async function removeCar(env: Env, photos: PhotoStore, ownerId: string, carId: string) {
  const row = await findOwned(env, carId, ownerId);
  await markCarRemoved(env, carId, nowIso());
  if (row.photo_id) await photos.delete(row.photo_id);
}

export async function setPhoto(
  env: Env,
  photos: PhotoStore,
  ownerId: string,
  carId: string,
  photo: { bytes: ArrayBuffer; type: PhotoType },
) {
  const row = await findOwned(env, carId, ownerId);
  const photoId = await photos.put(photo.bytes, photo.type);
  await saveCarPhotoId(env, carId, photoId, nowIso());
  if (row.photo_id) await photos.delete(row.photo_id);
  return toCar({ ...row, photo_id: photoId }, ownerId);
}
