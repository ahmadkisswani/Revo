import { MAX_CARS_PER_GARAGE, type Car, type CarInput, type UpdateCarInput } from "@revo/contracts";
import type { Env } from "../../env";
import type { CarAdded } from "../../events";
import { newId } from "../../lib/crypto";
import { ApiError } from "../../lib/errors";
import { outboxInsert } from "../../lib/outbox";
import { nowIso } from "../../lib/time";
import type { PhotoStore, PhotoType } from "../../lib/photos";

interface CarRow {
  id: string;
  owner_id: string;
  make: string;
  model: string;
  year: number;
  nickname: string | null;
  photo_id: string | null;
  created_at: string;
}

const COLUMNS = "id, owner_id, make, model, year, nickname, photo_id, created_at";

export const toCar = (row: CarRow): Car => ({
  id: row.id,
  ownerId: row.owner_id,
  make: row.make,
  model: row.model,
  year: row.year,
  nickname: row.nickname,
  photoUrl: row.photo_id ? `/api/v1/photos/${row.photo_id}` : null,
  createdAt: row.created_at,
});

export async function listCars(env: Env, ownerId: string): Promise<Car[]> {
  const { results } = await env.GARAGE_DB.prepare(
    `SELECT ${COLUMNS} FROM cars WHERE owner_id = ? AND deleted_at IS NULL ORDER BY created_at DESC`,
  )
    .bind(ownerId)
    .all<CarRow>();
  return results.map(toCar);
}

async function findRow(env: Env, carId: string): Promise<CarRow> {
  const row = await env.GARAGE_DB.prepare(`SELECT ${COLUMNS} FROM cars WHERE id = ? AND deleted_at IS NULL`)
    .bind(carId)
    .first<CarRow>();
  if (!row) throw ApiError.notFound("No such car");
  return row;
}

export async function getCar(env: Env, carId: string): Promise<Car> {
  return toCar(await findRow(env, carId));
}

/** Only the owner may change a car; others get 404, so car ids cannot be probed. */
async function findOwned(env: Env, carId: string, ownerId: string): Promise<CarRow> {
  const row = await findRow(env, carId);
  if (row.owner_id !== ownerId) throw ApiError.notFound("No such car");
  return row;
}

export async function addCar(env: Env, ownerId: string, input: CarInput, ownerName?: string) {
  const count = await env.GARAGE_DB.prepare(
    "SELECT COUNT(*) AS n FROM cars WHERE owner_id = ? AND deleted_at IS NULL",
  )
    .bind(ownerId)
    .first<{ n: number }>();
  if ((count?.n ?? 0) >= MAX_CARS_PER_GARAGE) {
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
  await env.GARAGE_DB.batch([
    env.GARAGE_DB.prepare(
      "INSERT INTO cars (id, owner_id, make, model, year, nickname, photo_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?)",
    ).bind(row.id, ownerId, row.make, row.model, row.year, row.nickname, now, now),
    outboxInsert(env.GARAGE_DB, event),
  ]);
  return { car: toCar(row), eventId: event.id };
}

export async function updateCar(env: Env, ownerId: string, carId: string, input: UpdateCarInput) {
  await findOwned(env, carId, ownerId);
  const row = await env.GARAGE_DB.prepare(
    `UPDATE cars
        SET make = COALESCE(?, make), model = COALESCE(?, model), year = COALESCE(?, year),
            nickname = CASE WHEN ? THEN ? ELSE nickname END, updated_at = ?
      WHERE id = ?
      RETURNING ${COLUMNS}`,
  )
    .bind(
      input.make ?? null,
      input.model ?? null,
      input.year ?? null,
      "nickname" in input ? 1 : 0,
      input.nickname ?? null,
      nowIso(),
      carId,
    )
    .first<CarRow>();
  return toCar(row!);
}

export async function removeCar(env: Env, photos: PhotoStore, ownerId: string, carId: string) {
  const row = await findOwned(env, carId, ownerId);
  await env.GARAGE_DB.prepare("UPDATE cars SET deleted_at = ?, photo_id = NULL WHERE id = ?")
    .bind(nowIso(), carId)
    .run();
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
  await env.GARAGE_DB.prepare("UPDATE cars SET photo_id = ?, updated_at = ? WHERE id = ?")
    .bind(photoId, nowIso(), carId)
    .run();
  if (row.photo_id) await photos.delete(row.photo_id);
  return toCar({ ...row, photo_id: photoId });
}
