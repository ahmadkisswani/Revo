import type { Gif } from "@revo/contracts";

/**
 * GIFs from GIPHY (ADR 0034). The key stays on the server: phones search through
 * /api/v1/gifs. GIF addresses are always built here from a checked id, never taken from a client.
 */
export interface GifEnv {
  GIPHY_API_KEY?: string;
  /** Tests point this at a stand-in; normally GIPHY itself. */
  GIPHY_API_BASE?: string;
}

/** Ratings we show: everyday GIFs, nothing adult. */
const ALLOWED_RATINGS = new Set(["g", "pg", "pg-13"]);
export const GIF_ID = /^[A-Za-z0-9]{4,40}$/;
const PAGE = 24;

const base = (env: GifEnv) => env.GIPHY_API_BASE ?? "https://api.giphy.com";

export function gifUrl(id: string, small = false): string {
  return `https://media.giphy.com/media/${id}/${small ? "200w" : "giphy"}.webp`;
}

interface GiphyItem {
  id: string;
  title?: string;
  rating?: string;
  images?: {
    fixed_width?: { width?: string; height?: string };
    original?: { width?: string; height?: string };
  };
}

export function toGif(item: GiphyItem): Gif | null {
  if (!GIF_ID.test(item.id) || !ALLOWED_RATINGS.has((item.rating ?? "").toLowerCase())) return null;
  const size = item.images?.fixed_width ?? item.images?.original ?? {};
  const width = Number(size.width) || 200;
  const height = Number(size.height) || 200;
  return {
    id: item.id,
    url: gifUrl(item.id),
    previewUrl: gifUrl(item.id, true),
    width,
    height,
    title: (item.title ?? "").slice(0, 80),
  };
}

/** Search (or trending when q is empty). Never throws: a GIPHY problem just means no GIFs. */
export async function searchGifs(
  env: GifEnv,
  q: string,
  offset: number,
  lang: string,
  type: "gifs" | "stickers" = "gifs",
): Promise<{ enabled: boolean; items: Gif[]; next: number | null }> {
  if (!env.GIPHY_API_KEY) return { enabled: false, items: [], next: null };
  const url = new URL(`/v1/${type}/${q ? "search" : "trending"}`, base(env));
  url.searchParams.set("api_key", env.GIPHY_API_KEY);
  url.searchParams.set("limit", String(PAGE));
  url.searchParams.set("offset", String(offset));
  url.searchParams.set("rating", "pg-13");
  if (type === "gifs") url.searchParams.set("bundle", "messaging_non_clips");
  if (q) {
    url.searchParams.set("q", q);
    url.searchParams.set("lang", lang === "ar" ? "ar" : "en");
  }
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) return { enabled: true, items: [], next: null };
    const body = (await res.json()) as {
      data?: GiphyItem[];
      pagination?: { total_count?: number; count?: number; offset?: number };
    };
    const items = (body.data ?? []).map(toGif).filter((g): g is Gif => g !== null);
    const p = body.pagination ?? {};
    const after = (p.offset ?? offset) + (p.count ?? 0);
    return {
      enabled: true,
      items,
      next: p.count && after < Math.min(p.total_count ?? 0, 500) ? after : null,
    };
  } catch {
    return { enabled: true, items: [], next: null };
  }
}

/** Looks a GIF up by id and checks its rating, so nobody can attach an adult GIF by its id. */
export async function checkGif(
  env: GifEnv,
  id: string,
): Promise<{ id: string; w: number; h: number } | null> {
  if (!env.GIPHY_API_KEY || !GIF_ID.test(id)) return null;
  const url = new URL(`/v1/gifs/${id}`, base(env));
  url.searchParams.set("api_key", env.GIPHY_API_KEY);
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) return null;
    const gif = toGif(((await res.json()) as { data?: GiphyItem }).data ?? { id: "" });
    return gif ? { id: gif.id, w: gif.width, h: gif.height } : null;
  } catch {
    return null;
  }
}

/** A stored GIF ({id, w, h} as JSON) as the app shows it. */
export function storedGif(json: string | null): { url: string; width: number; height: number } | null {
  if (!json) return null;
  try {
    const g = JSON.parse(json) as { id: string; w: number; h: number };
    return GIF_ID.test(g.id) ? { url: gifUrl(g.id), width: g.w, height: g.h } : null;
  } catch {
    return null;
  }
}
