import { configRoutes } from "./modules/config/routes";
import { gifRoutes } from "./modules/gifs/routes";
import { pushRoutes } from "./modules/push/routes";
import { reportRoutes } from "./modules/reports/routes";
import { groupRoutes } from "./modules/groups/routes";
import { chatRoutes } from "./modules/chats/routes";
import { inboxRoutes } from "./modules/inbox/routes";
import { requestMetrics } from "./lib/analytics";
import { adminRoutes } from "./modules/admin/routes";
import { Hono } from "hono";
import type { AppEnv } from "./env";
import { ApiError } from "./lib/errors";
import { authRoutes } from "./modules/auth/routes";
import { foryouRoutes } from "./modules/foryou/routes";
import { garageRoutes, photoRoutes } from "./modules/garage/routes";
import { marketRoutes } from "./modules/market/routes";
import { avatarRoutes, peopleRoutes } from "./modules/people/routes";
import { alertsRoutes } from "./modules/alerts/routes";
import { liveRoutes } from "./modules/live/routes";
import { postsRoutes } from "./modules/posts/routes";
import { publicRoutes } from "./modules/public/routes";
import { searchRoutes } from "./modules/search/routes";
import { csrfGuard, errorHandler, requestContext } from "./middleware/security";
import { guardWrites, loadCaller } from "./middleware/session";
import { conditionalGet } from "./middleware/conditional-get";
import { liveSync } from "./middleware/live-sync";

export const app = new Hono<AppEnv>().basePath("/api/v1");

/**
 * Browsers report here what the page security rule (CSP, apps/web/public/_headers) blocked, so a
 * blocked script or picture shows in the logs instead of only in someone's browser. It changes
 * nothing, so it sits before the session and write checks (browsers can't add our header).
 * Rate limited per address; the report is cut short and only a few fields are logged.
 */
app.post("/csp-report", async (c) => {
  const ip = c.req.header("cf-connecting-ip") ?? "unknown";
  const allowed = (await c.env.WRITE_LIMITER?.limit({ key: `csp:${ip}` }))?.success ?? true;
  if (allowed) {
    const text = (await c.req.text().catch(() => "")).slice(0, 4000);
    try {
      const body = JSON.parse(text) as
        { "csp-report"?: Record<string, unknown> } | { body?: Record<string, unknown> }[];
      const report = Array.isArray(body) ? body[0]?.body : body["csp-report"];
      const field = (a: string, b: string) => String(report?.[a] ?? report?.[b] ?? "").slice(0, 200);
      console.warn(
        JSON.stringify({
          msg: "csp blocked",
          directive: field("effective-directive", "effectiveDirective"),
          blocked: field("blocked-uri", "blockedURL"),
          page: field("document-uri", "documentURL").replace(/\?.*$/, ""),
        }),
      );
    } catch {
      // not a report: ignore
    }
  }
  return c.body(null, 204);
});

// liveSync tells your other windows what you changed; conditionalGet makes refreshes cheap (ADR 0069).
app.use(requestContext, requestMetrics, csrfGuard, loadCaller, guardWrites, liveSync, conditionalGet);
app.onError(errorHandler);
app.notFound((c) => {
  const error = ApiError.notFound("No such endpoint");
  return c.json(error.toProblem(c.get("requestId") ?? "unknown"), 404, {
    "Content-Type": "application/problem+json",
  });
});

// version: the commit "Release to production" deployed (wrangler --var GIT_SHA), null otherwise.
app.get("/health", (c) => c.json({ status: "ok", env: c.env.APP_ENV, version: c.env.GIT_SHA ?? null }));
app.route("/auth", authRoutes);
app.route("/people", peopleRoutes);
app.route("/garage", garageRoutes);
app.route("/photos", photoRoutes);
app.route("/market", marketRoutes);
app.route("/posts", postsRoutes);
app.route("/alerts", alertsRoutes);
app.route("/live", liveRoutes);
app.route("/avatars", avatarRoutes);
app.route("/search", searchRoutes);
app.route("/foryou", foryouRoutes);
app.route("/admin", adminRoutes);
app.route("/chats", chatRoutes);
app.route("/inbox", inboxRoutes);
app.route("/groups", groupRoutes);
app.route("/push", pushRoutes);
app.route("/gifs", gifRoutes);
app.route("/config", configRoutes);
// Shared links for people who are not signed in (ADR 0073).
app.route("/public", publicRoutes);
// Reports and appeals (ADR 0031): /reports, /appeals.
app.route("/", reportRoutes);

/**
 * GET /api/v1/openapi.json — every endpoint and method, for phone app developers (ADR 0026).
 * Made from the routes themselves, so it never falls behind. Shapes live in @revo/contracts.
 */
app.get("/openapi.json", (c) => {
  const paths: Record<string, Record<string, { summary: string }>> = {};
  for (const route of app.routes) {
    if (route.method === "ALL" || route.path.includes("*")) continue;
    const path = route.path.replace(/:(\w+)/g, "{$1}");
    (paths[path] ??= {})[route.method.toLowerCase()] = { summary: `${route.method} ${path}` };
  }
  return c.json(
    {
      openapi: "3.1.0",
      info: {
        title: "Revo API",
        version: "1",
        description:
          "Phone apps: sign in with header `X-Revo-Session: token`, read `X-Revo-Session-Token` from the answer, then send `Authorization: Bearer <token>`.",
      },
      components: { securitySchemes: { bearer: { type: "http", scheme: "bearer" } } },
      security: [{ bearer: [] }],
      paths,
    },
    200,
    { "Cache-Control": "public, max-age=300" },
  );
});

/** GET /api/v1/docs — Swagger, to read and try the API in a browser (ADR 0026). */
app.get("/docs", (c) =>
  c.html(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Revo API</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/swagger-ui-dist@5.17.14/swagger-ui.css"
 integrity="sha384-wxLW6kwyHktdDGr6Pv1zgm/VGJh99lfUbzSn6HNHBENZlCN7W602k9VkGdxuFvPn" crossorigin="anonymous">
</head><body><div id="api"></div>
<script src="https://cdn.jsdelivr.net/npm/swagger-ui-dist@5.17.14/swagger-ui-bundle.js"
 integrity="sha384-wmyclcVGX/WhUkdkATwhaK1X1JtiNrr2EoYJ+diV3vj4v6OC5yCeSu+yW13SYJep" crossorigin="anonymous"></script>
<script src="/api/v1/docs.js"></script></body></html>`,
    200,
    {
      // Only Swagger's pinned files (checked by hash) and our own script may run on this page.
      "Content-Security-Policy":
        "default-src 'none'; script-src 'self' https://cdn.jsdelivr.net; style-src https://cdn.jsdelivr.net 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'",
      "Cache-Control": "public, max-age=300",
    },
  ),
);
app.get("/docs.js", (c) =>
  c.body('window.ui = SwaggerUIBundle({ url: "/api/v1/openapi.json", dom_id: "#api" });', 200, {
    "Content-Type": "text/javascript; charset=utf-8",
    "Cache-Control": "public, max-age=300",
  }),
);
