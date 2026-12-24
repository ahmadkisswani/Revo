/**
 * What other modules may ask the posts module (ADR 0053): a module reads only its own database,
 * so others call these instead of querying posts themselves.
 */
import type { Env } from "../../env";
import { postsCountRow } from "./repository";

/** How many posts someone has outside groups (their profile shows it). */
export function postsCountOf(env: Env, accountId: string): Promise<number> {
  return postsCountRow(env, accountId);
}
