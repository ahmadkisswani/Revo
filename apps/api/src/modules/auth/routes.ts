import { googleSignInInput, signInInput, signUpInput } from "@revo/contracts";
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from "@simplewebauthn/server";
import type { Context } from "hono";
import * as z from "zod/mini";
import { Hono } from "hono";
import type { AppEnv } from "../../env";
import {
  PASSKEY_COOKIE,
  clearSessionCookie,
  readCookie,
  serializePasskeyCookie,
  serializeSessionCookie,
} from "../../lib/cookies";
import { allowedOrigins } from "../../middleware/security";
import { parseBody } from "../../lib/validation";
import { rateLimit } from "../../middleware/rate-limit";
import { SESSION_TTL_MS, callerOf, isSecure, requireCaller } from "../../middleware/session";
import { relayOutbox } from "../../lib/outbox";
import { googleConfig, googleIdentity, linkGoogle, signInWithGoogle } from "./google";
import {
  CHALLENGE_TTL_MS,
  listPasskeys,
  register,
  registrationOptions,
  removePasskey,
  signInOptions,
  signInWithPasskey,
  type RelyingParty,
} from "./passkeys";
import { createSession, revokeSession, signIn, signUp, toSessionUser } from "./service";

/** The browser's WebAuthn answer, checked in detail by the WebAuthn library. */
const credentialBody = z.object({
  response: z.looseObject({
    id: z.string().check(z.minLength(1), z.maxLength(1024)),
    rawId: z.string().check(z.minLength(1), z.maxLength(1024)),
    type: z.literal("public-key"),
    response: z.looseObject({}),
  }),
});

export const authRoutes = new Hono<AppEnv>()
  .post("/sign-up", rateLimit("AUTH_LIMITER", "sign-up"), async (c) => {
    const input = await parseBody(c.req.raw, signUpInput);
    const { account, eventId } = await signUp(c.env, input);

    // Fast path for the event; the cron relay retries it if the queue is briefly unavailable.
    c.executionCtx.waitUntil(relayOutbox(c.env, "AUTH_DB", [eventId]).catch(() => undefined));

    await startSession(c, account.id);
    return c.json(toSessionUser(account), 201);
  })
  .post("/sign-in", rateLimit("AUTH_LIMITER", "sign-in"), async (c) => {
    const input = await parseBody(c.req.raw, signInInput);
    const account = await signIn(c.env, input);
    await startSession(c, account.id);
    return c.json(toSessionUser(account));
  })
  // Public settings the sign-in page needs; Google is hidden when it is not set up.
  .get("/config", (c) =>
    c.json({ google: googleConfig(c.env) }, 200, { "Cache-Control": "public, max-age=300" }),
  )
  .post("/google", rateLimit("AUTH_LIMITER", "google"), async (c) => {
    const { idToken } = await parseBody(c.req.raw, googleSignInInput);
    const { account, eventId } = await signInWithGoogle(c.env, idToken);
    if (eventId) c.executionCtx.waitUntil(relayOutbox(c.env, "AUTH_DB", [eventId]).catch(() => undefined));
    await startSession(c, account.id);
    return c.json(toSessionUser(account), eventId ? 201 : 200);
  })
  .post("/google/link", requireCaller, rateLimit("AUTH_LIMITER", "google"), async (c) => {
    const { idToken } = await parseBody(c.req.raw, googleSignInInput);
    return c.json(await linkGoogle(c.env, callerOf(c).accountId, idToken));
  })
  .get("/google", requireCaller, async (c) =>
    c.json({ google: await googleIdentity(c.env, callerOf(c).accountId) }),
  )
  .post("/passkeys/sign-in/options", rateLimit("AUTH_LIMITER", "passkey"), async (c) => {
    const { options, challengeId } = await signInOptions(c.env, relyingParty(c));
    setChallengeCookie(c, challengeId);
    return c.json(options);
  })
  .post("/passkeys/sign-in/verify", rateLimit("AUTH_LIMITER", "passkey"), async (c) => {
    const { response } = await parseBody(c.req.raw, credentialBody);
    const account = await signInWithPasskey(
      c.env,
      relyingParty(c),
      takeChallengeCookie(c),
      response as unknown as AuthenticationResponseJSON,
    );
    await startSession(c, account.id);
    return c.json(toSessionUser(account));
  })
  .get("/passkeys", requireCaller, async (c) => c.json(await listPasskeys(c.env, callerOf(c).accountId)))
  .post("/passkeys/register/options", requireCaller, rateLimit("AUTH_LIMITER", "passkey"), async (c) => {
    const { options, challengeId } = await registrationOptions(c.env, relyingParty(c), callerOf(c));
    setChallengeCookie(c, challengeId);
    return c.json(options);
  })
  .post("/passkeys/register/verify", requireCaller, rateLimit("AUTH_LIMITER", "passkey"), async (c) => {
    const { response } = await parseBody(c.req.raw, credentialBody);
    const passkey = await register(
      c.env,
      relyingParty(c),
      callerOf(c),
      takeChallengeCookie(c),
      response as unknown as RegistrationResponseJSON,
      c.req.header("user-agent"),
    );
    return c.json(passkey, 201);
  })
  .delete("/passkeys/:id", requireCaller, async (c) => {
    await removePasskey(c.env, callerOf(c).accountId, c.req.param("id"));
    return c.body(null, 204);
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

/** Password, passkey and Google sign-in all end here: one kind of Revo session. */
async function startSession(c: Context<AppEnv>, accountId: string) {
  const token = await createSession(c.env, accountId, c.req.header("user-agent"));
  c.header("Set-Cookie", serializeSessionCookie(token, cookieOptions(c.req.url)), { append: true });
}

/** Passkeys belong to the site's own host name; the browser enforces it too. */
function relyingParty(c: Context<AppEnv>): RelyingParty {
  const url = new URL(c.req.url);
  return { rpID: url.hostname, origins: [...new Set([...allowedOrigins(c.env), url.origin])] };
}

function setChallengeCookie(c: Context<AppEnv>, challengeId: string) {
  c.header("Set-Cookie", serializePasskeyCookie(challengeId, CHALLENGE_TTL_MS / 1000, isSecure(c.req.url)), {
    append: true,
  });
}

/** Reads the ceremony cookie and clears it: a challenge is good for one try. */
function takeChallengeCookie(c: Context<AppEnv>) {
  const id = readCookie(c.req.header("cookie"), PASSKEY_COOKIE);
  c.header("Set-Cookie", serializePasskeyCookie("", 0, isSecure(c.req.url)), { append: true });
  return id;
}

function cookieOptions(url: string) {
  return { maxAgeSeconds: SESSION_TTL_MS / 1000, secure: isSecure(url) };
}
