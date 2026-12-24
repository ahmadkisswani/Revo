import type {
  DetailsResponse,
  Gender,
  PrivateDetails,
  SuggestedDetails,
  UpdateDetailsInput,
} from "@revo/contracts";
import type { Env } from "../../env";
import { ApiError } from "../../lib/errors";
import { nowIso } from "../../lib/time";

/**
 * "About you" (ADR 0039). Private: only GET/PUT /people/me/details ever return these, to their
 * owner. Nothing here is copied into profiles, posts or search.
 */
type Row = {
  country: string | null;
  city: string | null;
  birth_year: number | null;
  gender: Gender | null;
  language: string | null;
  time_zone: string | null;
  suggestions: number;
  partners: number;
  prompt_dismissed: number;
};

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

function toDetails(row: Row | null): PrivateDetails {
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
  const row = await env.PEOPLE_DB.prepare("SELECT * FROM private_details WHERE account_id = ?")
    .bind(me)
    .first<Row>();
  return { details: toDetails(row), suggested: suggestedDetails(request) };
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
  const columns: [string, string | number | null][] = [];
  const set = (column: string, value: string | number | boolean | null | undefined) => {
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
  const now = nowIso();
  const names = columns.map(([name]) => name);
  await env.PEOPLE_DB.prepare(
    `INSERT INTO private_details (account_id, ${[...names, "updated_at"].join(", ")})
     VALUES (?, ${[...names, "updated_at"].map(() => "?").join(", ")})
     ON CONFLICT (account_id) DO UPDATE SET ${[...names, "updated_at"].map((n) => `${n} = excluded.${n}`).join(", ")}`,
  )
    .bind(me, ...columns.map(([, value]) => value), now)
    .run();
  return getDetails(env, me, request);
}

/** The birth year someone gave, if any. */
export async function birthYearOf(env: Env, accountId: string): Promise<number | null> {
  const row = await env.PEOPLE_DB.prepare("SELECT birth_year FROM private_details WHERE account_id = ?")
    .bind(accountId)
    .first<{ birth_year: number | null }>();
  return row?.birth_year ?? null;
}

/** Selling and messaging new people need a birth year; asks for it if missing (ADR 0039). */
export async function requireBirthYear(env: Env, accountId: string): Promise<number> {
  const year = await birthYearOf(env, accountId);
  if (!year) throw ApiError.detailsNeeded({ birthYear: "details.birthYearNeeded" });
  return year;
}

/** Under 18 this year (by birth year only, so it errs on the young side). */
export const isMinor = (birthYear: number) => new Date().getUTCFullYear() - birthYear < 18;
