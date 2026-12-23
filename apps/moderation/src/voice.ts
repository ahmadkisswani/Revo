import type { CheckEnv } from "./check";

/** At most this many voice notes a day are turned into text (Workers AI speech-to-text). */
const DEFAULT_DAILY_VOICE_CHECKS = 500;
export type VoiceEnv = CheckEnv & { VOICE_DAILY_CHECKS?: string };

/** Counts today's voice checks; false once the daily limit is reached. Its own row: `voice-<day>`. */
async function withinVoiceBudget(env: VoiceEnv): Promise<boolean> {
  const cap = Number(env.VOICE_DAILY_CHECKS ?? DEFAULT_DAILY_VOICE_CHECKS);
  const row = await env.MODERATION_DB.prepare(
    `INSERT INTO ai_usage (day, checks) VALUES (?1, 1)
     ON CONFLICT (day) DO UPDATE SET checks = checks + 1 WHERE checks < ?2
     RETURNING checks`,
  )
    .bind(`voice-${new Date().toISOString().slice(0, 10)}`, cap)
    .first<{ checks: number }>();
  return row !== null;
}

function base64(bytes: ArrayBuffer): string {
  const u8 = new Uint8Array(bytes);
  let s = "";
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000));
  return btoa(s);
}

/**
 * What was said in a voice note, as text (ADR 0035), so the normal text checks can run on it.
 * Returns "" when there is nothing to check: no AI binding (local development), over the daily
 * limit, or speech-to-text failed. A failure never blocks a message; it is logged.
 */
export async function transcribe(env: VoiceEnv, audio: ArrayBuffer): Promise<string> {
  if (!env.AI || audio.byteLength === 0) return "";
  if (!(await withinVoiceBudget(env))) {
    console.warn(JSON.stringify({ msg: "voice check skipped: daily limit reached" }));
    return "";
  }
  try {
    const out = (await env.AI.run("@cf/openai/whisper-large-v3-turbo", { audio: base64(audio) })) as {
      text?: string;
    };
    return (out.text ?? "").trim().slice(0, 2000);
  } catch (error) {
    console.warn(JSON.stringify({ msg: "voice check failed", error: String(error) }));
    return "";
  }
}
