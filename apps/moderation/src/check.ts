import type { ModerationCategory } from "@revo/contracts";
import { openAiPhoto, openAiTexts, type Hints, type Problem } from "./openai";
import { insultHint, threatHint, wordProblem } from "./words";

/** Llama Guard 3 hazard codes Revo blocks. Others (advice, privacy, elections…) don't apply here. */
const BLOCKED: Record<string, ModerationCategory> = {
  S1: "violence",
  S3: "sexual",
  S4: "child",
  S10: "hate",
  S12: "sexual",
};

/** Keeps each Llama Guard check small, so the free daily share covers more posts. */
const MAX_AI_CHARS = 1500;
/** OpenAI reads each text whole: 2000 is the longest text Revo takes (a post, group rules). */
const MAX_OPENAI_CHARS = 2000;
const DEFAULT_DAILY_AI_CHECKS = 300;

export interface CheckEnv {
  MODERATION_DB: D1Database;
  AI?: Ai;
  AI_DAILY_CHECKS?: string;
  /** OpenAI's free moderation model: photos, and text when Llama Guard can't check. */
  OPENAI_API_KEY?: string;
  /** Tests only: a fake moderation model. */
  OPENAI_MODERATION_URL?: string;
}

/**
 * Takes one AI check from today's free share. Workers AI gives every account 10,000 free
 * Neurons a day and one check is about 15–40 of them, so a cap of 300 stays inside it and
 * Revo never pays. Past the cap, only the word list runs until midnight UTC.
 */
async function takeAiCheck(env: CheckEnv): Promise<boolean> {
  const cap = Number(env.AI_DAILY_CHECKS ?? DEFAULT_DAILY_AI_CHECKS);
  const row = await env.MODERATION_DB.prepare(
    `INSERT INTO ai_usage (day, checks) VALUES (?1, 1)
     ON CONFLICT (day) DO UPDATE SET checks = checks + 1 WHERE checks < ?2
     RETURNING checks`,
  )
    .bind(new Date().toISOString().slice(0, 10), cap)
    .first<{ checks: number }>();
  return row !== null;
}

/** Llama Guard's verdict: the first blocked category, or null when the text is fine. */
export function verdictOf(output: Ai_Cf_Meta_Llama_Guard_3_8B_Output): ModerationCategory | null {
  const response = output.response;
  let codes: string[] = [];
  if (typeof response === "string") {
    // "safe", or "unsafe\nS10" / "unsafe\nS1,S10"
    if (!response.trim().toLowerCase().startsWith("unsafe")) return null;
    codes = response.match(/S\d+/gi) ?? [];
  } else if (response && response.safe === false) {
    codes = response.categories ?? [];
  }
  for (const code of codes) {
    const category = BLOCKED[code.trim().toUpperCase()];
    if (category) return category;
  }
  return null;
}

/** Llama Guard's verdict, or undefined when it did not check (no AI, daily cap, or a failure). */
async function llamaGuard(env: CheckEnv, text: string): Promise<ModerationCategory | null | undefined> {
  if (!env.AI || !(await takeAiCheck(env))) return undefined;
  try {
    const output = await env.AI.run("@cf/meta/llama-guard-3-8b", {
      messages: [{ role: "user", content: text.slice(0, MAX_AI_CHARS) }],
      max_tokens: 16,
      temperature: 0,
    });
    return verdictOf(output as Ai_Cf_Meta_Llama_Guard_3_8B_Output);
  } catch (error) {
    console.error("moderation AI failed", error);
    return undefined;
  }
}

/**
 * OpenAI first (free, no daily cap, and the only one of the two that sees bullying and threats,
 * with a score for how sure it is: ADR 0066), each text on its own in one request. When it can't
 * answer in time, Llama Guard (Cloudflare, free daily share; its categories are all serious).
 * If neither can, the text is allowed: being down must not stop people posting, and the word
 * list already ran. Undefined: no AI answered.
 */
/**
 * Llama Guard's answer as a problem. Its "violent crimes" (S1) also catches car talk and jokes, and
 * the fallback runs whenever OpenAI is slow (2.5 s), so it is only a normal strike (ADR 0066).
 */
export function guardProblem(category: ModerationCategory): Problem {
  return { category, strike: category === "violence" ? "normal" : "serious" };
}

async function aiProblem(env: CheckEnv, texts: string[], hints: Hints): Promise<Problem | null | undefined> {
  const first = await openAiTexts(
    env,
    texts.map((text) => text.slice(0, MAX_OPENAI_CHARS)),
    hints,
  );
  if (first !== undefined) return first;
  const guard = await llamaGuard(env, texts.join("\n\n"));
  if (guard === undefined) return undefined;
  return guard ? guardProblem(guard) : null;
}

/** The first problem in any of the photos, or null. Checked side by side. */
export async function findPhotoProblem(
  env: CheckEnv,
  photos: { bytes: ArrayBuffer; type: string }[],
): Promise<ModerationCategory | null> {
  const verdicts = await Promise.all(photos.map((photo) => openAiPhoto(env, photo)));
  return verdicts.find((verdict): verdict is ModerationCategory => typeof verdict === "string") ?? null;
}

/**
 * The problem in the texts and what it costs the writer, or null (ADR 0066). The word list
 * first: free and instant.
 * - Bad words and insults aimed at someone: a normal strike, no AI needed.
 * - A clear threat from the word list ("kill yourself"): blocked; a serious strike only if the
 *   AI also scores it a sure threat.
 * - Everything else is the AI's call; a threat-like phrase ("بقتلك") or a soft insult ("يا كلب")
 *   only lowers its bar.
 */
export async function findProblem(env: CheckEnv, texts: string[]): Promise<Problem | null> {
  const parts = texts.map((text) => text.trim()).filter(Boolean);
  if (parts.length === 0) return null;
  const words = parts.map(wordProblem);
  if (words.includes("threat")) {
    const ai = await aiProblem(env, parts, { threat: true });
    const sure = ai?.category === "threat" && ai.strike === "serious";
    return { category: "threat", strike: sure ? "serious" : "normal" };
  }
  for (const category of ["words", "harassment"] as const)
    if (words.includes(category)) return { category, strike: "normal" };
  const hints = { threat: parts.some(threatHint), insult: parts.some(insultHint) };
  return (await aiProblem(env, parts, hints)) ?? null;
}
