import type { Env } from "../../env";
import type { RevoEvent } from "../../events";
import { outboxInsert } from "../../lib/outbox";

/**
 * All SQL of the garage module (ADR 0052). No rules here (who owns what, limits): the service
 * decides; these functions only read and write rows. Removed cars are never returned.
 */

export interface CarRow {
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

export const carRowsOfOwner = (env: Env, ownerId: string) =>
  env.GARAGE_DB.prepare(
    `SELECT ${COLUMNS} FROM cars WHERE owner_id = ? AND deleted_at IS NULL ORDER BY created_at DESC`,
  )
    .bind(ownerId)
    .all<CarRow>()
    .then((r) => r.results);

export const carRowById = (env: Env, carId: string) =>
  env.GARAGE_DB.prepare(`SELECT ${COLUMNS} FROM cars WHERE id = ? AND deleted_at IS NULL`)
    .bind(carId)
    .first<CarRow>();

/** Cars by id in one query (in no order). */
export const carRowsByIds = (env: Env, ids: string[]) =>
  env.GARAGE_DB.prepare(
    `SELECT ${COLUMNS} FROM cars WHERE deleted_at IS NULL AND id IN (SELECT value FROM json_each(?))`,
  )
    .bind(JSON.stringify(ids))
    .all<CarRow>()
    .then((r) => r.results);

export const carCountOfOwner = (env: Env, ownerId: string) =>
  env.GARAGE_DB.prepare("SELECT COUNT(*) AS n FROM cars WHERE owner_id = ? AND deleted_at IS NULL")
    .bind(ownerId)
    .first<{ n: number }>()
    .then((row) => row?.n ?? 0);

/** The car and its event are saved together or not at all. */
export async function insertCar(env: Env, row: CarRow, at: string, event: RevoEvent) {
  const db = env.GARAGE_DB;
  await db.batch([
    db
      .prepare(
        "INSERT INTO cars (id, owner_id, make, model, year, nickname, photo_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?)",
      )
      .bind(row.id, row.owner_id, row.make, row.model, row.year, row.nickname, at, at),
    outboxInsert(db, event),
  ]);
}

/** null keeps the old value; the nickname changes only when `setNickname` (then null clears it). */
export const updateCarRow = (
  env: Env,
  carId: string,
  change: {
    make: string | null;
    model: string | null;
    year: number | null;
    setNickname: boolean;
    nickname: string | null;
    at: string;
  },
) =>
  env.GARAGE_DB.prepare(
    `UPDATE cars
        SET make = COALESCE(?, make), model = COALESCE(?, model), year = COALESCE(?, year),
            nickname = CASE WHEN ? THEN ? ELSE nickname END, updated_at = ?
      WHERE id = ?
      RETURNING ${COLUMNS}`,
  )
    .bind(
      change.make,
      change.model,
      change.year,
      change.setNickname ? 1 : 0,
      change.nickname,
      change.at,
      carId,
    )
    .first<CarRow>();

export const markCarRemoved = (env: Env, carId: string, at: string) =>
  env.GARAGE_DB.prepare("UPDATE cars SET deleted_at = ?, photo_id = NULL WHERE id = ?").bind(at, carId).run();

export const saveCarPhotoId = (env: Env, carId: string, photoId: string, at: string) =>
  env.GARAGE_DB.prepare("UPDATE cars SET photo_id = ?, updated_at = ? WHERE id = ?")
    .bind(photoId, at, carId)
    .run();

/** Up to 5 makes in someone's garage, lower case, no repeats. */
export const makesOfOwner = (env: Env, ownerId: string) =>
  env.GARAGE_DB.prepare(
    "SELECT DISTINCT LOWER(TRIM(make)) AS make FROM cars WHERE owner_id = ? AND deleted_at IS NULL LIMIT 5",
  )
    .bind(ownerId)
    .all<{ make: string }>()
    .then((r) => r.results.map((row) => row.make));

/** The newest cars of these makes (any case). */
export const newestCarsOfMakes = (env: Env, makes: string[], limit: number) =>
  env.GARAGE_DB.prepare(
    `SELECT owner_id, make, model FROM cars
      WHERE deleted_at IS NULL AND make COLLATE NOCASE IN (${makes.map(() => "?").join(",")})
      ORDER BY created_at DESC LIMIT ?`,
  )
    .bind(...makes, limit)
    .all<{ owner_id: string; make: string; model: string }>()
    .then((r) => r.results);

/** People among `others` who own the same make and model as one of my cars, with that car's name. */
export async function sameCarOwnerRows(env: Env, me: string, others: string[]) {
  const { results } = await env.GARAGE_DB.prepare(
    `WITH mine AS (
       SELECT LOWER(TRIM(make)) AS mk, LOWER(TRIM(model)) AS md, MIN(make || ' ' || model) AS title
         FROM cars WHERE owner_id = ?1 AND deleted_at IS NULL GROUP BY 1, 2)
     SELECT c.owner_id, MIN(mine.title) AS title FROM cars c
       JOIN mine ON LOWER(TRIM(c.make)) = mine.mk AND LOWER(TRIM(c.model)) = mine.md
      WHERE c.deleted_at IS NULL AND c.owner_id IN (SELECT value FROM json_each(?2))
      GROUP BY c.owner_id`,
  )
    .bind(me, JSON.stringify(others))
    .all<{ owner_id: string; title: string }>();
  return results;
}

// ---------------------------------------------------------------- account removal (ADR 0056)

/** Photo ids of every car of `owner`, removed cars too. */
export const carPhotoIdsOfOwner = (env: Env, owner: string) =>
  env.GARAGE_DB.prepare("SELECT photo_id FROM cars WHERE owner_id = ? AND photo_id IS NOT NULL")
    .bind(owner)
    .all<{ photo_id: string }>()
    .then((r) => r.results.map((row) => row.photo_id));

/** Deletes every car row of `owner`. */
export async function deleteCarsOfOwner(env: Env, owner: string): Promise<void> {
  await env.GARAGE_DB.prepare("DELETE FROM cars WHERE owner_id = ?").bind(owner).run();
}

// ---------------------------------------------------------------- data export (ADR 0057)

/** Someone's own cars, as stored ("download my data"). */
export const personalCarRows = (env: Env, me: string) =>
  env.GARAGE_DB.prepare("SELECT * FROM cars WHERE owner_id = ?")
    .bind(me)
    .all<Record<string, unknown>>()
    .then((r) => r.results);
