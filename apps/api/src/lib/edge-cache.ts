import type { Env } from "../env";

/**
 * A short-lived copy of an answer that is the same for everyone, kept in Cloudflare's cache in
 * the data centre that served it. Use it only for answers that don't depend on who asks (no
 * "liked by me", no blocks). The Worker still runs; this saves the database work and time.
 * Off in local development, so tests always see fresh data.
 */
export async function sharedCache<T>(
  env: Pick<Env, "APP_ENV">,
  key: string,
  seconds: number,
  load: () => Promise<T>,
  wait: (work: Promise<unknown>) => void,
): Promise<T> {
  const cache = env.APP_ENV === "development" || typeof caches === "undefined" ? null : caches.default;
  const request = new Request(`https://cache.revo.internal/${key}`);
  const cached = await cache?.match(request);
  if (cached) return (await cached.json()) as T;
  const value = await load();
  if (cache) {
    const copy = new Response(JSON.stringify(value), {
      headers: { "Content-Type": "application/json", "Cache-Control": `public, max-age=${seconds}` },
    });
    wait(cache.put(request, copy).catch(() => undefined));
  }
  return value;
}
