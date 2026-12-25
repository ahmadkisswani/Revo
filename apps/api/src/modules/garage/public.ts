/**
 * What the garage module offers other modules. They call these functions and never read
 * the garage's tables, so the garage can change its storage without breaking them.
 */
import type { Car } from "@revo/contracts";
import type { Env } from "../../env";
import { carPhotoIdsOfOwner, deleteCarsOfOwner, sameCarOwnerRows } from "./repository";
import { personalCarRows } from "./repository";
import { toCar } from "./service";
import { carRowsByIds, makesOfOwner, newestCarsOfMakes } from "./repository";

/** Cars by id in one query; removed cars are simply missing from the result. */
export async function carsByIds(env: Env, ids: string[]): Promise<Map<string, Car>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map();
  return new Map((await carRowsByIds(env, unique)).map((row) => [row.id, toCar(row)]));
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
  return makesOfOwner(env, ownerId);
}

/** Recent owners of cars of these makes, one car each ("Nissan GT-R"), for People to follow. */
export async function ownersOfMakes(
  env: Env,
  makes: string[],
  limit = 30,
): Promise<{ ownerId: string; car: string }[]> {
  const unique = [...new Set(makes.map((make) => make.trim()).filter(Boolean))].slice(0, 5);
  if (unique.length === 0) return [];
  const results = await newestCarsOfMakes(env, unique, limit * 2);
  const byOwner = new Map<string, string>();
  for (const row of results)
    if (!byOwner.has(row.owner_id)) byOwner.set(row.owner_id, `${row.make} ${row.model}`);
  return [...byOwner].slice(0, limit).map(([ownerId, car]) => ({ ownerId, car }));
}

/**
 * Of these people, the ones with a car of the same make and model as one in `me`'s garage
 * (case and spaces don't matter), with that car's name as `me` wrote it ("BMW 330i"). For the
 * share sheet's car mark (ADR 0051).
 */
export async function sameCarOwners(env: Env, me: string, ids: string[]): Promise<Map<string, string>> {
  const others = [...new Set(ids)].filter((id) => id !== me);
  if (others.length === 0) return new Map();
  const rows = await sameCarOwnerRows(env, me, others);
  return new Map(rows.map((row) => [row.owner_id, row.title.trim()]));
}

// ---------------------------------------------------------------- account removal (ADR 0056)

/** Deletes every car of a leaving account; returns the car photos to delete from storage. */
export async function eraseAccountCars(env: Env, me: string): Promise<string[]> {
  const photoIds = await carPhotoIdsOfOwner(env, me);
  await deleteCarsOfOwner(env, me);
  return photoIds;
}

/** Someone's own cars for "download my data" (ADR 0057). */
export async function personalGarageData(env: Env, me: string) {
  return { cars: await personalCarRows(env, me) };
}

// ---------------------------------------------------------------- public links (ADR 0073)

import { listCars } from "./service";

/** Someone's cars, for their public profile (the caller decides whether the profile is shown). */
export function carsOfOwner(env: Env, ownerId: string): Promise<Car[]> {
  return listCars(env, ownerId, ownerId);
}
