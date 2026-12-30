import type { Env } from "../../env";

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

/** The account is erased: its phones and browsers are forgotten. */
export async function forgetAccountPush(env: Env, me: string): Promise<void> {
  await env.ALERTS.forgetAccount(me);
}
