import type { ModerationCategory } from "@revo/contracts";
import { openAiPhoto, openAiText } from "./openai";
import { wordProblem } from "./words";

/** Llama Guard 3 hazard codes Revo blocks. Others (advice, privacy, elections…) don't apply here. */
const BLOCKED: Record<string, ModerationCategory> = {
  S1: "violence",
  S3: "sexual",
  S4: "child",
  S10: "hate",
  S12: "sexual",
};

/** Keeps each check small, so the free daily share covers more posts. */
const MAX_AI_CHARS = 1500;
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
 * with a score for how sure it is: ADR 0066). When it can't answer, Llama Guard (Cloudflare,
 * free daily share). If neither can, the text is allowed: being down must not stop people
 * posting, and the word list already ran.
 */
async function aiVerdict(env: CheckEnv, text: string): Promise<ModerationCategory | null> {
  const first = await openAiText(env, text.slice(0, MAX_AI_CHARS));
  if (first !== undefined) return first;
  return (await llamaGuard(env, text)) ?? null;
}

/** The first problem in any of the photos, or null. Checked side by side. */
export async function findPhotoProblem(
  env: CheckEnv,
  photos: { bytes: ArrayBuffer; type: string }[],
): Promise<ModerationCategory | null> {
  const verdicts = await Promise.all(photos.map((photo) => openAiPhoto(env, photo)));
  return verdicts.find((verdict): verdict is ModerationCategory => typeof verdict === "string") ?? null;
}

/** The first problem in any of the texts, or null. The word list first: free and instant. */
export async function findProblem(env: CheckEnv, texts: string[]): Promise<ModerationCategory | null> {
  const parts = texts.map((text) => text.trim()).filter(Boolean);
  if (parts.length === 0) return null;
  const words = parts.map(wordProblem);
  for (const category of ["threat", "words", "harassment"] as const)
    if (words.includes(category)) return category;
  return aiVerdict(env, parts.join("\n\n"));
}
