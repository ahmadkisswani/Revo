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
import { searchRoutes } from "./modules/search/routes";
import { csrfGuard, errorHandler, requestContext } from "./middleware/security";
import { guardWrites, loadCaller } from "./middleware/session";

export const app = new Hono<AppEnv>().basePath("/api/v1");

app.use(requestContext, requestMetrics, csrfGuard, loadCaller, guardWrites);
app.onError(errorHandler);
app.notFound((c) => {
  const error = ApiError.notFound("No such endpoint");
  return c.json(error.toProblem(c.get("requestId") ?? "unknown"), 404, {
    "Content-Type": "application/problem+json",
  });
});

app.get("/health", (c) => c.json({ status: "ok", env: c.env.APP_ENV }));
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
