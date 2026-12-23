import { Hono } from "hono";
import type { AppEnv } from "../../env";
import { sharedCache } from "../../lib/edge-cache";
import { searchGifs } from "../../lib/gifs";
import { rateLimit } from "../../middleware/rate-limit";
import { requireCaller } from "../../middleware/session";

/** /api/v1/gifs?q=&offset=&type=stickers — GIF search through Revo, so the GIPHY key never leaves the server. */
export const gifRoutes = new Hono<AppEnv>()
  .use(requireCaller)
  .get("/", rateLimit("WRITE_LIMITER", "gifs"), async (c) => {
    const q = (c.req.query("q") ?? "").trim().toLowerCase().slice(0, 50);
    const offset = Math.min(Math.max(Number(c.req.query("offset")) || 0, 0), 480);
    const lang = c.req.query("lang") === "ar" ? "ar" : "en";
    // Stickers are GIFs with see-through backgrounds: same checks, same storage.
    const type = c.req.query("type") === "stickers" ? "stickers" : "gifs";
    // The same search for everyone: cached at the edge for 10 minutes.
    const result = await sharedCache(
      c.env,
      `gifs/v2/${type}/${lang}/${offset}/${encodeURIComponent(q)}`,
      600,
      () => searchGifs(c.env, q, offset, lang, type),
      (w) => c.executionCtx.waitUntil(w),
    );
    return c.json(result, 200, { "Cache-Control": "private, max-age=300" });
  });
