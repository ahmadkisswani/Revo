import { describe, expect, it } from "vitest";
import { transcribe, type VoiceEnv } from "../../moderation/src/voice";

/** A stand-in database (only the daily counter) and speech-to-text. */
function env(options: { said?: string; fail?: boolean; used?: number; cap?: string } = {}) {
  let used = options.used ?? 0;
  const calls: unknown[] = [];
  const fake = {
    MODERATION_DB: {
      prepare: () => ({
        bind: (_day: string, cap: number) => ({
          first: async () => (used < cap ? { checks: ++used } : null),
        }),
      }),
    },
    AI: {
      run: async (model: string, input: unknown) => {
        calls.push({ model, input });
        if (options.fail) throw new Error("model down");
        return { text: options.said ?? "" };
      },
    },
    VOICE_DAILY_CHECKS: options.cap,
  } as unknown as VoiceEnv;
  return { fake, calls };
}

const audio = new Uint8Array([1, 2, 3, 4]).buffer;

describe("voice note checks", () => {
  it("turns what was said into text with Workers AI speech-to-text", async () => {
    const { fake, calls } = env({ said: "  see you at the meet  " });
    expect(await transcribe(fake, audio)).toBe("see you at the meet");
    expect(calls).toEqual([{ model: "@cf/openai/whisper-large-v3-turbo", input: { audio: "AQIDBA==" } }]);
  });

  it("stops at the daily limit, and never blocks when speech-to-text fails", async () => {
    expect(await transcribe(env({ said: "hello", used: 2, cap: "2" }).fake, audio)).toBe("");
    expect(await transcribe(env({ fail: true }).fake, audio)).toBe("");
  });

  it("does nothing without the AI binding (local development)", async () => {
    const { fake } = env({ said: "hello" });
    expect(await transcribe({ ...fake, AI: undefined } as VoiceEnv, audio)).toBe("");
  });
});
