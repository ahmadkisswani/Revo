import type { DetailsResponse, PrivateDetails, SuggestedDetails, UpdateDetailsInput } from "@revo/contracts";
import type { Env } from "../../env";
import { ApiError } from "../../lib/errors";
import { nowIso } from "../../lib/time";
import { birthYearRow, detailsRow, upsertDetails, type DetailsRow } from "./repository";

/**
 * "About you" (ADR 0039). Private: only GET/PUT /people/me/details ever return these, to their
 * owner. Nothing here is copied into profiles, posts or search.
 */
const EMPTY: PrivateDetails = {
  country: null,
  city: null,
  birthYear: null,
  gender: null,
  language: null,
  timeZone: null,
  suggestions: true,
  partners: false,
  promptDismissed: false,
};

function toDetails(row: DetailsRow | null): PrivateDetails {
  if (!row) return EMPTY;
  return {
    country: row.country,
    city: row.city,
    birthYear: row.birth_year,
    gender: row.gender,
    language: row.language,
    timeZone: row.time_zone,
    suggestions: row.suggestions === 1,
    partners: row.partners === 1,
    promptDismissed: row.prompt_dismissed === 1,
  };
}

/** A real IANA time zone, checked by the runtime itself. */
function validTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/** Cloudflare's guess from the network connection: city level, no permission prompt, never stored. */
export function suggestedDetails(request: Request): SuggestedDetails {
  const cf = (request as Request & { cf?: { country?: string; city?: string; timezone?: string } }).cf;
  const country =
    cf?.country && /^[A-Z]{2}$/.test(cf.country) && cf.country !== "XX" && cf.country !== "T1"
      ? cf.country
      : null;
  return { country, city: cf?.city ?? null, timeZone: cf?.timezone ?? null };
}

export async function getDetails(env: Env, me: string, request: Request): Promise<DetailsResponse> {
  return { details: toDetails(await detailsRow(env, me)), suggested: suggestedDetails(request) };
}

/** Saves only the items sent; null clears one. */
export async function updateDetails(
  env: Env,
  me: string,
  input: UpdateDetailsInput,
  request: Request,
): Promise<DetailsResponse> {
  if (input.timeZone && !validTimeZone(input.timeZone))
    throw ApiError.validation({ timeZone: "details.timeZone" });
  const columns: [keyof DetailsRow, string | number | null][] = [];
  const set = (column: keyof DetailsRow, value: string | number | boolean | null | undefined) => {
    if (value === undefined) return;
    columns.push([column, typeof value === "boolean" ? (value ? 1 : 0) : value === "" ? null : value]);
  };
  set("country", input.country);
  set("city", input.city);
  set("birth_year", input.birthYear);
  set("gender", input.gender);
  set("language", input.language);
  set("time_zone", input.timeZone);
  set("suggestions", input.suggestions);
  set("partners", input.partners);
  set("prompt_dismissed", input.promptDismissed);
  await upsertDetails(env, me, columns, nowIso());
  return getDetails(env, me, request);
}

/** The birth year someone gave, if any. */
export async function birthYearOf(env: Env, accountId: string): Promise<number | null> {
  return birthYearRow(env, accountId);
}

/** Selling and messaging new people need a birth year; asks for it if missing (ADR 0039). */
export async function requireBirthYear(env: Env, accountId: string): Promise<number> {
  const year = await birthYearOf(env, accountId);
  if (!year) throw ApiError.detailsNeeded({ birthYear: "details.birthYearNeeded" });
  return year;
}

/** Under 18 this year (by birth year only, so it errs on the young side). */
export const isMinor = (birthYear: number) => new Date().getUTCFullYear() - birthYear < 18;
