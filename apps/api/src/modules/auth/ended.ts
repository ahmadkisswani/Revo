import type { Env } from "../../env";
import { closeLive } from "../live/close";
import { forgetPush } from "../push/public";

/**
 * One sign-in ended (sessionId), or all of an account's (null): its live sockets close and its
 * phones stop getting pushes (ADR 0080). Best effort: never fails the sign-out itself.
 */
export async function signInEnded(env: Env, accountId: string, sessionId: string | null): Promise<void> {
  await Promise.all([closeLive(env, accountId, sessionId), forgetPush(env, accountId, sessionId)]);
}
