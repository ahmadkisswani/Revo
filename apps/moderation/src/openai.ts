import type { ModerationCategory } from "@revo/contracts";

/**
 * OpenAI's moderation model (omni-moderation-latest): free, and it understands photos as well
 * as text in many languages. The key is a Worker secret (OPENAI_API_KEY), never in the code.
 */
const URL = "https://api.openai.com/v1/moderations";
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
}

/** The first blocked category OpenAI flagged, or null. */
export function openAiVerdict(result: OpenAiResult | undefined): ModerationCategory | null {
  if (!result?.flagged || !result.categories) return null;
  for (const [flag, category] of BLOCKED) if (result.categories[flag]) return category;
  return null;
}

type Input = { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } };

/** Asks OpenAI. Returns undefined when it could not answer (no key, down, or over its limit). */
async function ask(key: string | undefined, input: Input[]): Promise<ModerationCategory | null | undefined> {
  if (!key) return undefined;
  try {
    const response = await fetch(URL, {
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
    return openAiVerdict(data.results?.[0]);
  } catch (error) {
    console.error("OpenAI moderation failed", error);
    return undefined;
  }
}

export function openAiText(key: string | undefined, text: string) {
  return ask(key, [{ type: "text", text }]);
}

export function openAiPhoto(key: string | undefined, photo: { bytes: ArrayBuffer; type: string }) {
  return ask(key, [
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
