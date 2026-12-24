/**
 * What other modules may ask the posts module (ADR 0053): a module reads only its own database,
 * so others call these instead of querying posts themselves.
 */
import type { Env } from "../../env";
import { postsCountRow } from "./repository";
import { createdPerDayRows, personalPostRows } from "./repository";

/** How many posts someone has outside groups (their profile shows it). */
export function postsCountOf(env: Env, accountId: string): Promise<number> {
  return postsCountRow(env, accountId);
}

/** Posts, likes or comments made per day since that day (YYYY-MM-DD), for the admin dashboard. */
export function postsPerDay(
  env: Env,
  what: "posts" | "likes" | "comments",
  since: string,
): Promise<{ day: string; n: number }[]> {
  return createdPerDayRows(env, what, since);
}

/** Someone's own posts, comments and likes for "download my data" (ADR 0042, 0057). */
export function personalPostsData(env: Env, me: string) {
  return personalPostRows(env, me);
}
