/**
 * "About you" (ADR 0039): private details only their owner ever sees. Nothing is required here;
 * a few features ask for one item when they need it. Revo suggests values (network location, the
 * phone's language and time zone) but saves only what the person confirms.
 */
import * as z from "zod/mini";

export const GENDERS = ["male", "female", "unsaid"] as const;
export type Gender = (typeof GENDERS)[number];
/** Youngest age Revo accepts. */
export const MIN_AGE = 13;

export interface PrivateDetails {
  /** ISO 3166 country code, e.g. "JO". */
  country: string | null;
  city: string | null;
  birthYear: number | null;
  gender: Gender | null;
  language: string | null;
  timeZone: string | null;
  /** Use these details to suggest people, posts and groups. On unless switched off. */
  suggestions: boolean;
  /** Share with partners. Off unless the person switches it on; nothing is shared today. */
  partners: boolean;
  /** The person tapped Skip on the "complete your profile" card. */
  promptDismissed: boolean;
}

/** What Revo can guess without asking (from the network connection); never saved by itself. */
export interface SuggestedDetails {
  country: string | null;
  city: string | null;
  timeZone: string | null;
}

export interface DetailsResponse {
  details: PrivateDetails;
  suggested: SuggestedDetails;
}

const thisYear = () => new Date().getUTCFullYear();

export const updateDetailsInput = z.object({
  country: z.optional(z.nullable(z.string().check(z.regex(/^[A-Z]{2}$/, "details.country")))),
  city: z.optional(z.nullable(z.string().check(z.trim(), z.maxLength(60, "details.city")))),
  birthYear: z.optional(
    z.nullable(
      z.number().check(
        z.int("details.birthYear"),
        z.refine((year) => year >= 1900 && year <= thisYear() - MIN_AGE, "details.birthYear"),
      ),
    ),
  ),
  gender: z.optional(z.nullable(z.enum(GENDERS, "details.gender"))),
  language: z.optional(z.nullable(z.string().check(z.regex(/^[a-z]{2,3}(-[A-Z]{2})?$/, "details.language")))),
  timeZone: z.optional(z.nullable(z.string().check(z.maxLength(64, "details.timeZone")))),
  suggestions: z.optional(z.boolean()),
  partners: z.optional(z.boolean()),
  promptDismissed: z.optional(z.boolean()),
});
export type UpdateDetailsInput = z.infer<typeof updateDetailsInput>;
