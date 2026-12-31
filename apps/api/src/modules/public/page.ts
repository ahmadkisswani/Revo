import { publicConfig } from "../config/public";
/**
 * Link previews (ADR 0073). WhatsApp, X and Facebook read a page's head without running its
 * scripts, so for a shared post, listing or profile the Worker rewrites the app's index.html head:
 * the old description and og:/twitter: tags go, the post's own (escaped, short) ones come in.
 * The same rules as the public API decide; when a visitor may not see it (off, hidden, missing),
 * the head says only "Revo". Every such page tells search engines not to index it (no robots.txt
 * Disallow: that would stop them reading the noindex).
 */
import { PUBLIC_PATH } from "@revo/contracts";
import type { Env } from "../../env";
import { readCookie, SESSION_COOKIE } from "../../lib/cookies";
import { publicLimit } from "./limit";
import { PUBLIC_MAX_AGE } from "./routes";
import { previewOf, type Preview } from "./service";

type Kind = "post" | "listing" | "person";

/** The shared thing an address is about, or null for every other page. */
export function publicPageOf(pathname: string): { kind: Kind; id: string } | null {
  const match = PUBLIC_PATH.exec(pathname);
  if (!match) return null;
  const [, section, id] = match as unknown as [string, string, string];
  if (section === "market" && id === "new") return null;
  const kind: Kind = section === "posts" ? "post" : section === "people" ? "person" : "listing";
  return { kind, id };
}

const escape = (text: string) =>
  text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

/** The generic preview: nothing about anyone. */
const GENERIC: Preview = {
  title: "Revo",
  description: "Revo: the social app for people who love their cars.",
  image: null,
};

/** The app's picture when the post has none (PNG, which every preview reader takes). */
const APP_IMAGE = "/icon-512.png";
/** Photos are made at this width for previews: at least 600 px wide, as they ask. */
const PREVIEW_WIDTH = 960;

function headTags(preview: Preview, url: string, origin: string, siteName: string): string {
  const image = preview.image ? `${origin}${preview.image}?w=${PREVIEW_WIDTH}` : `${origin}${APP_IMAGE}`;
  const tags: [string, string, string][] = [
    ["name", "robots", "noindex"],
    ["name", "description", preview.description],
    ["property", "og:site_name", siteName],
    ["property", "og:type", "website"],
    ["property", "og:title", preview.title],
    ["property", "og:description", preview.description],
    ["property", "og:url", url],
    ["property", "og:image", image],
    ["name", "twitter:card", preview.image ? "summary_large_image" : "summary"],
    ["name", "twitter:title", preview.title],
    ["name", "twitter:description", preview.description],
    ["name", "twitter:image", image],
  ];
  return tags.map(([attr, key, value]) => `<meta ${attr}="${key}" content="${escape(value)}">`).join("");
}

/** The page differs with and without a session, so caches must keep them apart. */
function varyOnCookie(response: Response): Response {
  const copy = new Response(response.body, response);
  copy.headers.set("Vary", "Cookie");
  return copy;
}

/**
 * The app page for a shared address, with its preview in the head. Signed-in people (a session
 * cookie) get the page as it is: they use the normal app, and crawlers never have a cookie.
 */
export async function servePublicPage(
  request: Request,
  env: Env,
  page: { kind: Kind; id: string },
): Promise<Response> {
  const asset = await env.ASSETS.fetch(request);
  if (readCookie(request.headers.get("cookie") ?? undefined, SESSION_COOKIE)) return varyOnCookie(asset);
  if (!asset.ok || !asset.headers.get("content-type")?.includes("text/html")) return varyOnCookie(asset);

  const url = new URL(request.url);
  // The shared address is the public one from config/site.json (ADR 0084), not whichever host was asked.
  const site = publicConfig(env, request.url);
  // The same key as the page's API call (limit.ts); bots on their own limiter.
  const { limiter, key } = publicLimit(request);
  const allowed = (await env[limiter]?.limit({ key }))?.success ?? true;
  const preview = (allowed ? await previewOf(env, page.kind, page.id).catch(() => null) : null) ?? GENERIC;

  const rewritten = new HTMLRewriter()
    .on('meta[name="description"], meta[name="robots"], meta[property^="og:"], meta[name^="twitter:"]', {
      element: (el) => {
        el.remove();
      },
    })
    .on("title", {
      element: (el) => {
        el.setInnerContent(preview.title);
      },
    })
    .on("head", {
      element: (el) => {
        el.append(
          headTags(preview, `${site.publicOrigin}${url.pathname}`, site.apiOrigin, site.companyName),
          { html: true },
        );
      },
    })
    .transform(asset);

  const headers = new Headers(rewritten.headers);
  headers.set("X-Robots-Tag", "noindex, nofollow");
  headers.set("Cache-Control", `private, max-age=${PUBLIC_MAX_AGE}`);
  headers.set("Vary", "Cookie");
  headers.delete("ETag");
  headers.delete("Content-Length");
  return new Response(rewritten.body, { status: rewritten.status, headers });
}
