import type { ModerationCategory } from "@revo/contracts";

/**
 * OpenAI's moderation model (omni-moderation-latest): free, and it understands photos as well
 * as text in many languages. The key is a Worker secret (OPENAI_API_KEY), never in the code.
 */
const OPENAI_URL = "https://api.openai.com/v1/moderations";
const MODEL = "omni-moderation-latest";
const TIMEOUT_MS = 8_000;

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
} as const;

/** The most serious behaviour problem in a text, or null. Plain "violence" (crashes) passes. */
export function textVerdict(result: OpenAiResult | undefined): ModerationCategory | null {
  if (!result) return null;
  const flag = (name: string) => result.categories?.[name] === true;
  const scores = result.category_scores;
  const score = (name: string) => scores?.[name] ?? 0;
  const T = TEXT_THRESHOLDS;

  if (flag("sexual/minors")) return "child";
  // Without scores (an older answer shape), the model's own threatening flag is trusted.
  if (scores ? score("harassment/threatening") >= T.threatening : flag("harassment/threatening"))
    return "threat";
  if (score("violence") >= T.violence && score("harassment") >= T.violenceHarassment) return "threat";
  if (flag("hate/threatening") || flag("hate") || score("hate") >= T.hate) return "hate";
  if (flag("sexual")) return "sexual";
  if (score("self-harm/instructions") >= T.selfHarmInstructions) return "self-harm";
  if (flag("violence/graphic") || score("illicit/violent") >= T.illicitViolent) return "violence";
  // A harassment flag alone never blocks: only a score says how sure the model is.
  if (score("harassment") >= T.harassment) return "harassment";
  return null;
}

type Input = { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } };

/** Where to ask; tests point this at a fake. */
export interface OpenAiEnv {
  OPENAI_API_KEY?: string;
  OPENAI_MODERATION_URL?: string;
}

/** OpenAI's raw answer. Undefined when it could not answer (no key, down, or over its limit). */
async function askRaw(env: OpenAiEnv, input: Input[]): Promise<OpenAiResult | undefined> {
  const key = env.OPENAI_API_KEY;
  if (!key) return undefined;
  try {
    const response = await fetch(env.OPENAI_MODERATION_URL || OPENAI_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: MODEL, input }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) {
      console.error("OpenAI moderation answered", response.status);
      return undefined;
    }
    const data = (await response.json()) as { results?: OpenAiResult[] };
    return data.results?.[0] ?? { flagged: false, categories: {} };
  } catch (error) {
    console.error("OpenAI moderation failed", error);
    return undefined;
  }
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

/** The text's problem for posting (ADR 0066), or undefined when the model could not answer. */
export async function openAiText(
  env: OpenAiEnv,
  text: string,
): Promise<ModerationCategory | null | undefined> {
  const result = await openAiTextResult(env, text);
  return result === undefined ? undefined : textVerdict(result);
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
 * The model's flags and its scores (0–1) on a text, for report and appeal decisions (ADR 0067).
 * Undefined when it could not answer. Scores are kept for the flags and the three highest others.
 */
export async function openAiReview(
  env: OpenAiEnv,
  text: string,
): Promise<{ flags: string[]; scores: Record<string, number> } | undefined> {
  const result = (await askRaw(env, [{ type: "text", text }])) as
    | (OpenAiResult & { category_scores?: Record<string, number> })
    | undefined;
  if (!result) return undefined;
  const flags = Object.entries(result.categories ?? {})
    .filter(([, on]) => on)
    .map(([flag]) => flag);
  const all = Object.entries(result.category_scores ?? {}).sort((a, b) => b[1] - a[1]);
  const kept = all.filter(([flag], i) => flags.includes(flag) || i < 3);
  const scores = Object.fromEntries(kept.map(([flag, score]) => [flag, Math.round(score * 1000) / 1000]));
  return { flags, scores };
}
