import type { Env } from "../../env";

/** Closes someone's live sockets of one sign-in, or all of them (null). Best effort, like signal. */
export async function closeLive(env: Env, accountId: string, sessionId: string | null): Promise<void> {
  try {
    await env.LIVE.get(env.LIVE.idFromName(accountId)).closeSessions(sessionId);
  } catch (error) {
    console.error(JSON.stringify({ level: "warn", message: "live close failed", error: String(error) }));
  }
}
