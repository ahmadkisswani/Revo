import { signInInput, signUpInput } from "@revo/contracts";
import { Hono } from "hono";
import type { AppEnv } from "../../env";
import { clearSessionCookie, serializeSessionCookie } from "../../lib/cookies";
import { parseBody } from "../../lib/validation";
import { rateLimit } from "../../middleware/rate-limit";
import { SESSION_TTL_MS, callerOf, isSecure, requireCaller } from "../../middleware/session";
import { relayOutbox } from "../../lib/outbox";
import { createSession, revokeSession, signIn, signUp, toSessionUser } from "./service";

export const authRoutes = new Hono<AppEnv>()
  .post("/sign-up", rateLimit("AUTH_LIMITER", "sign-up"), async (c) => {
    const input = await parseBody(c.req.raw, signUpInput);
    const { account, eventId } = await signUp(c.env, input);

    // Fast path for the event; the cron relay retries it if the queue is briefly unavailable.
    c.executionCtx.waitUntil(relayOutbox(c.env, "AUTH_DB", [eventId]).catch(() => undefined));

    const token = await createSession(c.env, account.id, c.req.header("user-agent"));
    c.header("Set-Cookie", serializeSessionCookie(token, cookieOptions(c.req.url)));
    return c.json(toSessionUser(account), 201);
  })
  .post("/sign-in", rateLimit("AUTH_LIMITER", "sign-in"), async (c) => {
    const input = await parseBody(c.req.raw, signInInput);
    const account = await signIn(c.env, input);
    const token = await createSession(c.env, account.id, c.req.header("user-agent"));
    c.header("Set-Cookie", serializeSessionCookie(token, cookieOptions(c.req.url)));
    return c.json(toSessionUser(account));
  })
  .post("/sign-out", async (c) => {
    const caller = c.get("caller");
    if (caller) await revokeSession(c.env, caller.sessionId);
    c.header("Set-Cookie", clearSessionCookie(isSecure(c.req.url)));
    return c.body(null, 204);
  })
  .get("/session", requireCaller, (c) => {
    const caller = callerOf(c);
    return c.json({
      id: caller.accountId,
      email: caller.email,
      username: caller.username,
      displayName: caller.displayName,
    });
  });

function cookieOptions(url: string) {
  return { maxAgeSeconds: SESSION_TTL_MS / 1000, secure: isSecure(url) };
}
