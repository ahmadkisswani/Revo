/**
 * What other modules may ask the groups module (ADR 0053): a module reads only its own database,
 * so others call these instead of querying groups themselves.
 */
import type { Env } from "../../env";
import { personalGroupRows } from "./repository";

/** The groups someone owns and their memberships, for "download my data" (ADR 0057). */
export function personalGroupsData(env: Env, me: string) {
  return personalGroupRows(env, me);
}
