/**
 * Meaning vectors: Google's EmbeddingGemma on Workers AI (100+ languages, Arabic included).
 * Its first 256 numbers still carry the meaning (it was trained for that), so Revo keeps 256
 * instead of 768: three times more posts fit in Vectorize's free storage.
 */
export const DIMENSIONS = 256;
const MODEL = "@cf/google/embeddinggemma-300m";
const MAX_CHARS = 1000;

export interface EmbedEnv {
  SEARCH_DB: D1Database;
  AI?: Ai;
  VECTORS?: Vectorize;
  /** Embeddings per day (UTC); past it, only word search runs until midnight. */
  EMBED_DAILY?: string;
}

/** Takes `count` embeddings from today's free share; false (and nothing taken) when it is used up. */
async function take(env: EmbedEnv, count: number): Promise<boolean> {
  const cap = Number(env.EMBED_DAILY ?? 3000);
  const row = await env.SEARCH_DB.prepare(
    `INSERT INTO ai_usage (day, embeds) SELECT ?1, ?2 WHERE ?2 <= ?3
     ON CONFLICT (day) DO UPDATE SET embeds = embeds + ?2 WHERE embeds + ?2 <= ?3
     RETURNING embeds`,
  )
    .bind(new Date().toISOString().slice(0, 10), count, cap)
    .first<{ embeds: number }>();
  return row !== null;
}

/** Shortens to 256 numbers and rescales to length 1, as cosine distance expects. */
export function shorten(vector: number[]): number[] {
  const short = vector.slice(0, DIMENSIONS);
  const length = Math.hypot(...short) || 1;
  return short.map((value) => value / length);
}

/**
 * Vectors for texts, or null when meaning search is off (local development), the daily share
 * is used up, or the model fails. Search still works with words alone.
 */
export async function embed(
  env: EmbedEnv,
  texts: string[],
  as: "query" | "document",
): Promise<number[][] | null> {
  if (!env.AI || !env.VECTORS || texts.length === 0) return null;
  if (!(await take(env, texts.length))) return null;
  // EmbeddingGemma expects these prefixes for search.
  const prompts = texts.map((text) =>
    as === "query"
      ? `task: search result | query: ${text}`
      : `title: none | text: ${text.slice(0, MAX_CHARS)}`,
  );
  try {
    const output = (await env.AI.run(MODEL, { text: prompts })) as { data?: number[][] };
    if (!output.data || output.data.length !== texts.length) return null;
    return output.data.map(shorten);
  } catch (error) {
    console.error("embedding failed", error);
    return null;
  }
}
