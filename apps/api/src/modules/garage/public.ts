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
