import type { Env } from "../../env";
import { openSessionIds } from "../auth/public";

/**
 * What other modules ask of push (ADR 0080). A sign-in ended (sessionId) or all of them (null):
 * the phones saved with it stop getting pushes. Best effort: never fails the caller.
 */
export async function forgetPush(env: Env, accountId: string, sessionId: string | null): Promise<void> {
  try {
    if (sessionId) await env.ALERTS.forgetSession(sessionId);
    else await env.ALERTS.forgetPhones(accountId);
  } catch (error) {
    console.error(JSON.stringify({ level: "warn", message: "push forget failed", error: String(error) }));
  }
}

/**
 * The account is erased: its phones and browsers are forgotten. Best effort, like forgetPush: the
 * alerts Worker being down or older must never stop an account from being deleted. The alerts
 * Worker also drops push devices whose account no longer exists when a push is refused.
 */
export async function forgetAccountPush(env: Env, me: string): Promise<void> {
  try {
    await env.ALERTS.forgetAccount(me);
  } catch (error) {
    console.error(
      JSON.stringify({
        level: "warn",
        message: "push forget account failed",
        account: me,
        error: String(error),
      }),
    );
  }
}

/** Sign-ins looked at per call: the ids go to the auth database as one JSON value. */
const PAGE = 200;

/**
 * Nightly (ADR 0080): phones saved with a sign-in that ran out or is gone are forgotten. Sign-outs
 * already forget their phones at once; this catches sign-ins that simply expired. The API checks
 * which sign-ins are open (auth) and tells alerts which ones ended, so neither reads the other's
 * database. Returns how many sign-ins ended.
 */
export async function forgetEndedPushSignIns(env: Env, deadline = Infinity): Promise<number> {
  let after = "";
  let ended = 0;
  while (Date.now() < deadline) {
    const ids = await env.ALERTS.deviceSessions(after, PAGE);
    if (ids.length === 0) break;
    const open = new Set(await openSessionIds(env, ids));
    const gone = ids.filter((id) => !open.has(id));
    if (gone.length) await env.ALERTS.forgetSessions(gone);
    ended += gone.length;
    if (ids.length < PAGE) break;
    after = ids.at(-1)!;
  }
  return ended;
}
