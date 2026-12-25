import type { ModerationCategory } from "@revo/contracts";

/**
 * OpenAI's moderation model (omni-moderation-latest): free, and it understands photos as well
 * as text in many languages. The key is a Worker secret (OPENAI_API_KEY), never in the code.
 */
const OPENAI_URL = "https://api.openai.com/v1/moderations";
const MODEL = "omni-moderation-latest";
/** Photos and report reviews: nobody is waiting on a send button. */
const TIMEOUT_MS = 8_000;
/** Text being posted: someone is waiting. Past this, the post goes out unchecked (fail-open). */
export const TEXT_TIMEOUT_MS = 2_500;

/** OpenAI's flags Revo blocks, most serious first. Plain "violence" is left out: car crash photos. */
const BLOCKED: [flag: string, category: ModerationCategory][] = [
  ["sexual/minors", "child"],
  ["hate/threatening", "hate"],
  ["hate", "hate"],
  ["sexual", "sexual"],
  ["violence/graphic", "violence"],
];

export interface OpenAiResult {
  flagged?: boolean;
  categories?: Record<string, boolean>;
  /** How sure the model is, 0 to 1, per category. */
  category_scores?: Record<string, number>;
}

/** The first blocked category OpenAI flagged, or null. */
export function openAiVerdict(result: OpenAiResult | undefined): ModerationCategory | null {
  if (!result?.flagged || !result.categories) return null;
  for (const [flag, category] of BLOCKED) if (result.categories[flag]) return category;
  return null;
}

/**
 * Text checked before it is posted (ADR 0066). The model's own flag decides the old, serious
 * categories (as before). Behaviour (bullying, threats, self-harm instructions) blocks only above
 * a score, because the model's harassment flag also fires on banter and car rivalry; below it,
 * the post goes out and a report still reaches the AI review (ADR 0046).
 */
export const TEXT_THRESHOLDS = {
  /** Threats against a person: blocked early, the cost of missing one is high. */
  threatening: 0.5,
  /** Only a threat the model is sure of suspends at once; below it, a normal strike. */
  threateningSerious: 0.85,
  /** The word list saw a threat-like phrase ("بقتلك", "I'll kill you"): the model needs less. */
  threateningWithHint: 0.3,
  /** Violence aimed at a person: high violence together with harassment toward someone. */
  violence: 0.85,
  violenceHarassment: 0.5,
  /** Hate without the model's own flag: still blocked when the model is fairly sure. */
  hate: 0.7,
  selfHarmInstructions: 0.5,
  /** Weapon or attack instructions ("illicit/violent"). */
  illicitViolent: 0.8,
  /** Bullying and insults: only when the model is very sure. */
  harassment: 0.85,
  /** The word list saw a soft insult said to someone ("يا كلب"): the model needs less. */
  harassmentWithHint: 0.5,
} as const;

/**
 * What a blocked text costs the writer (ADR 0066): nothing (self-harm instructions: the writer
 * may be at risk), a normal strike (counts toward a warning), or a serious one (suspended at once).
 */
export type StrikeWeight = "none" | "normal" | "serious";
export interface Problem {
  category: ModerationCategory;
  strike: StrikeWeight;
}

/**
 * The most serious problem in a text, or null. Plain "violence" (crashes) passes.
 * `hints`: the word list saw a threat-like phrase or a soft insult, so a lower score is enough.
 * Both lower bars (0.3 and 0.5) must be checked against the real model before launch.
 */
export interface Hints {
  threat?: boolean;
  insult?: boolean;
}
export function textProblem(result: OpenAiResult | undefined, hints: Hints = {}): Problem | null {
  if (!result) return null;
  const flag = (name: string) => result.categories?.[name] === true;
  const scores = result.category_scores;
  const score = (name: string) => scores?.[name] ?? 0;
  const T = TEXT_THRESHOLDS;
  const threatening = score("harassment/threatening");

  if (flag("sexual/minors")) return { category: "child", strike: "serious" };
  if (threatening >= T.threateningSerious) return { category: "threat", strike: "serious" };
  // Without scores (an older answer shape), the model's own flag blocks, as a normal strike.
  if (scores ? threatening >= T.threatening : flag("harassment/threatening"))
    return { category: "threat", strike: "normal" };
  if (hints.threat && threatening >= T.threateningWithHint) return { category: "threat", strike: "normal" };
  if (score("violence") >= T.violence && score("harassment") >= T.violenceHarassment)
    return { category: "threat", strike: "normal" };
  if (flag("hate/threatening") || flag("hate") || score("hate") >= T.hate)
    return { category: "hate", strike: "serious" };
  if (flag("sexual")) return { category: "sexual", strike: "serious" };
  if (score("self-harm/instructions") >= T.selfHarmInstructions)
    return { category: "self-harm", strike: "none" };
  if (flag("violence/graphic") || score("illicit/violent") >= T.illicitViolent)
    return { category: "violence", strike: "serious" };
  // A harassment flag alone never blocks: only a score says how sure the model is.
  if (score("harassment") >= (hints.insult ? T.harassmentWithHint : T.harassment))
    return { category: "harassment", strike: "normal" };
  return null;
}

/** Just the category of `textProblem`. */
export function textVerdict(result: OpenAiResult | undefined): ModerationCategory | null {
  return textProblem(result)?.category ?? null;
}

const WEIGHT_ORDER: StrikeWeight[] = ["none", "normal", "serious"];

/** The worst of several problems: a serious strike first, then a normal one, then none. */
export function worstProblem(problems: (Problem | null)[]): Problem | null {
  let worst: Problem | null = null;
  for (const problem of problems) {
    if (!problem) continue;
    if (!worst || WEIGHT_ORDER.indexOf(problem.strike) > WEIGHT_ORDER.indexOf(worst.strike)) worst = problem;
  }
  return worst;
}

type Input = { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } };

/** Where to ask; tests point this at a fake. */
export interface OpenAiEnv {
  OPENAI_API_KEY?: string;
  OPENAI_MODERATION_URL?: string;
}

/**
 * OpenAI's raw answers. Undefined when it could not answer (no key, down, slow, over its limit).
 * A list of strings gets one answer each; a list of parts (text and photo) is one input.
 */
async function askAll(
  env: OpenAiEnv,
  input: Input[] | string[],
  timeoutMs = TIMEOUT_MS,
): Promise<OpenAiResult[] | undefined> {
  const key = env.OPENAI_API_KEY;
  if (!key) return undefined;
  try {
    const response = await fetch(env.OPENAI_MODERATION_URL || OPENAI_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: MODEL, input }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) {
      console.error("OpenAI moderation answered", response.status);
      return undefined;
    }
    const data = (await response.json()) as { results?: OpenAiResult[] };
    return data.results ?? [];
  } catch (error) {
    console.error("OpenAI moderation failed", error);
    return undefined;
  }
}

async function askRaw(env: OpenAiEnv, input: Input[]): Promise<OpenAiResult | undefined> {
  const results = await askAll(env, input);
  if (!results) return undefined;
  return results[0] ?? { flagged: false, categories: {} };
}

async function ask(env: OpenAiEnv, input: Input[]): Promise<ModerationCategory | null | undefined> {
  const result = await askRaw(env, input);
  return result === undefined ? undefined : openAiVerdict(result);
}

/** Every flag the model raised on a text, or undefined when it could not answer. */
export async function openAiFlags(env: OpenAiEnv, text: string): Promise<string[] | undefined> {
  const result = await askRaw(env, [{ type: "text", text }]);
  if (!result) return undefined;
  return Object.entries(result.categories ?? {})
    .filter(([, on]) => on)
    .map(([flag]) => flag);
}

/** The model's whole answer on a text (flags and scores), or undefined when it could not answer. */
export function openAiTextResult(env: OpenAiEnv, text: string): Promise<OpenAiResult | undefined> {
  return askRaw(env, [{ type: "text", text }]);
}

/**
 * The worst problem in texts about to be posted (ADR 0066), each text judged on its own in one
 * request, or undefined when the model could not answer within TEXT_TIMEOUT_MS.
 */
export async function openAiTexts(
  env: OpenAiEnv,
  texts: string[],
  hints: Hints = {},
): Promise<Problem | null | undefined> {
  const results = await askAll(env, texts, TEXT_TIMEOUT_MS);
  if (!results) return undefined;
  return worstProblem(results.map((result) => textProblem(result, hints)));
}

export function openAiPhoto(env: OpenAiEnv, photo: { bytes: ArrayBuffer; type: string }) {
  return ask(env, [
    { type: "image_url", image_url: { url: `data:${photo.type};base64,${toBase64(photo.bytes)}` } },
  ]);
}

function toBase64(bytes: ArrayBuffer): string {
  const view = new Uint8Array(bytes);
  let binary = "";
  // In pieces: one huge String.fromCharCode call would overflow the stack.
  for (let i = 0; i < view.length; i += 0x8000) {
    binary += String.fromCharCode(...view.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

/**
 * The model's whole answer on a text, for report and appeal decisions (ADR 0067). Undefined when it
 * could not answer, or the answer was broken (no result): a decision then waits for the next run,
 * it is never taken as "clean".
 */
export async function openAiReview(env: OpenAiEnv, text: string): Promise<OpenAiResult | undefined> {
  const results = await askAll(env, [{ type: "text", text }]);
  const result = results?.[0];
  return result && (result.categories || result.category_scores) ? result : undefined;
}

/** What a decision keeps of the model's answer: its flags, and the scores of the flags and the 3 highest. */
export function reviewSummary(result: OpenAiResult | null): {
  flags: string[];
  scores: Record<string, number>;
} {
  if (!result) return { flags: [], scores: {} };
  const flags = Object.entries(result.categories ?? {})
    .filter(([, on]) => on)
    .map(([flag]) => flag);
  const all = Object.entries(result.category_scores ?? {}).sort((a, b) => b[1] - a[1]);
  const kept = all.filter(([flag], i) => flags.includes(flag) || i < 3);
  return {
    flags,
    scores: Object.fromEntries(kept.map(([flag, score]) => [flag, Math.round(score * 1000) / 1000])),
  };
}
