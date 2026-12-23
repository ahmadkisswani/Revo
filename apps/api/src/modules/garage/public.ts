/**
 * What the garage module offers other modules. They call these functions and never read
 * the garage's tables, so the garage can change its storage without breaking them.
 */
import type { Car } from "@revo/contracts";
import type { Env } from "../../env";
import { toCar } from "./service";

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

/** Cars by id in one query; removed cars are simply missing from the result. */
export async function carsByIds(env: Env, ids: string[]): Promise<Map<string, Car>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map();
  const { results } = await env.GARAGE_DB.prepare(
    `SELECT ${COLUMNS} FROM cars WHERE deleted_at IS NULL AND id IN (${unique.map(() => "?").join(",")})`,
  )
    .bind(...unique)
    .all<CarRow>();
  return new Map(results.map((row) => [row.id, toCar(row)]));
}

/**
 * Words for "Your interests" for each car: its make and "make model", lower case
 * ("toyota", "toyota supra"). Removed cars are missing.
 */
export async function carTags(env: Env, ids: string[]): Promise<Map<string, string[]>> {
  const cars = await carsByIds(env, ids);
  return new Map(
    [...cars].map(([id, car]) => {
      const make = car.make.trim().toLowerCase();
      return [id, [make, `${make} ${car.model.trim().toLowerCase()}`]];
    }),
  );
}

/** The car makes in someone's garage, lower case and without repeats (For you). */
export async function garageMakes(env: Env, ownerId: string): Promise<string[]> {
  const { results } = await env.GARAGE_DB.prepare(
    "SELECT DISTINCT LOWER(TRIM(make)) AS make FROM cars WHERE owner_id = ? AND deleted_at IS NULL LIMIT 5",
  )
    .bind(ownerId)
    .all<{ make: string }>();
  return results.map((row) => row.make);
}

/** Recent owners of cars of these makes, one car each ("Nissan GT-R"), for People to follow. */
export async function ownersOfMakes(
  env: Env,
  makes: string[],
  limit = 30,
): Promise<{ ownerId: string; car: string }[]> {
  const unique = [...new Set(makes.map((make) => make.trim()).filter(Boolean))].slice(0, 5);
  if (unique.length === 0) return [];
  const { results } = await env.GARAGE_DB.prepare(
    `SELECT owner_id, make, model FROM cars
      WHERE deleted_at IS NULL AND make COLLATE NOCASE IN (${unique.map(() => "?").join(",")})
      ORDER BY created_at DESC LIMIT ?`,
  )
    .bind(...unique, limit * 2)
    .all<{ owner_id: string; make: string; model: string }>();
  const byOwner = new Map<string, string>();
  for (const row of results)
    if (!byOwner.has(row.owner_id)) byOwner.set(row.owner_id, `${row.make} ${row.model}`);
  return [...byOwner].slice(0, limit).map(([ownerId, car]) => ({ ownerId, car }));
}
