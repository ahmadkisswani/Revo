import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import type { AppEnv } from "../src/env";
import { errorHandler, requestContext } from "../src/middleware/security";
import { rateLimit } from "../src/middleware/rate-limit";

function appWith(success: boolean, seen: string[]) {
  const app = new Hono<AppEnv>();
  app.use(requestContext);
  app.onError(errorHandler);
  app.post("/sign-in", rateLimit("AUTH_LIMITER", "sign-in"), (c) => c.text("ok"));
  const env = {
    AUTH_LIMITER: {
      limit: async ({ key }: { key: string }) => {
        seen.push(key);
        return { success };
      },
    },
  };
  return { app, env };
}

describe("rate limits", () => {
  it("lets requests through under the limit, keyed by client IP", async () => {
    const seen: string[] = [];
    const { app, env } = appWith(true, seen);

    const res = await app.request(
      "/sign-in",
      { method: "POST", headers: { "cf-connecting-ip": "203.0.113.9" } },
      env,
    );

    expect(res.status).toBe(200);
    expect(seen).toEqual(["sign-in:ip:203.0.113.9"]);
  });

  it("answers 429 with a problem body over the limit", async () => {
    const { app, env } = appWith(false, []);

    const res = await app.request("/sign-in", { method: "POST" }, env);

    expect(res.status).toBe(429);
    expect(((await res.json()) as { code: string }).code).toBe("rate_limited");
  });
});
