/**
 * What other modules may ask the market module (ADR 0053): a module reads only its own database,
 * so others call these instead of querying the market themselves.
 */
import type { Env } from "../../env";
import { createdPerDayRows, personalMarketRows } from "./repository";

/** Listings or market messages made per day since that day (YYYY-MM-DD), for the admin dashboard. */
export function marketPerDay(
  env: Env,
  what: "listings" | "messages",
  since: string,
): Promise<{ day: string; n: number }[]> {
  return createdPerDayRows(env, what, since);
}

/** Someone's own listings and the market messages they sent, for "download my data" (ADR 0057). */
export function personalMarketData(env: Env, me: string) {
  return personalMarketRows(env, me);
}
