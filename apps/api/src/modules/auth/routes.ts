import { DEVICE_ID_HEADER, DEVICE_NAME_HEADER, SESSION_MODE_HEADER } from "@revo/contracts";
import { appDeviceInput, refreshTokenInput, type AppDeviceInput, type AppTokens } from "@revo/contracts";
import {
  forgotPasswordInput,
  googleSignInInput,
  resetPasswordInput,
  signInInput,
  signUpInput,
  verifyEmailInput,
} from "@revo/contracts";
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from "@simplewebauthn/server";
import type { Context, Next } from "hono";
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
import { parseBody, parseValue } from "../../lib/validation";
import { ApiError } from "../../lib/errors";
import { screenNewName } from "../../lib/moderation";
import { rateLimit, rateLimitByEmail, rateLimitByRefreshToken } from "../../middleware/rate-limit";
import { SESSION_TTL_MS, callerOf, isSecure, requireCaller } from "../../middleware/session";
import { relayOutbox } from "../../lib/outbox";
import { photoCdnUrl } from "../../lib/photos";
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
import {
  confirmDeletion,
  currentSessionUser,
  openAppSession,
  openSession,
  resetPasswordWithCode,
  sendDeleteCode,
  sendResetCode,
  sendSignUpCode,
  sendVerifyCode,
  sessionUserFor,
  signedInUser,
  verifyEmail,
} from "./actions";
import { revokeSession, signIn, signUp } from "./service";
import { listDevices, refreshAppTokens, revokeDevice } from "./app-tokens";

/** The browser's WebAuthn answer, checked in detail by the WebAuthn library. */
const credentialBody = z.object({
  response: z.looseObject({
    id: z.string().check(z.minLength(1), z.maxLength(1024)),
    rawId: z.string().check(z.minLength(1), z.maxLength(1024)),
    type: z.literal("public-key"),
    response: z.looseObject({}),
  }),
});

/**
 * Signing out (or deleting the account) tells the browser to drop the API answers it kept for
 * cheap refreshes (ADR 0069). Only the HTTP cache: the app clears its own saved data itself, and
 * the saved app files stay so Revo still opens offline.
 */
const CLEAR_CACHE = '"cache"';

export const authRoutes = new Hono<AppEnv>()
  .post("/sign-up", rateLimit("AUTH_LIMITER", "sign-up"), checkDevice, async (c) => {
    const input = await parseBody(c.req.raw, signUpInput);
    // The name is public from the first moment, so it is checked like a profile (ADR 0066).
    await screenNewName(c, input.displayName);
    const { account, eventId } = await signUp(c.env, input);

    // Fast path for the event; the cron relay retries it if the queue is briefly unavailable.
    c.executionCtx.waitUntil(relayOutbox(c.env, "AUTH_DB", [eventId]).catch(() => undefined));

    // The confirmation code goes out in the background; "Send again" covers a failure.
    c.executionCtx.waitUntil(sendSignUpCode(c.env, account, c.req.header("accept-language")));

    const { tokens } = await startSession(c, account.id);
    return c.json(withTokens(await sessionUserFor(c.env, account), tokens), 201);
  })
  // Sends a new confirmation code (at most once a minute and 5 times an hour).
  .post("/email/code", requireCaller, rateLimit("AUTH_LIMITER", "email-code"), async (c) => {
    await sendVerifyCode(c.env, callerOf(c), c.req.header("accept-language"));
    return c.body(null, 204);
  })
  .post("/email/verify", requireCaller, rateLimit("AUTH_LIMITER", "email-verify"), async (c) => {
    const { code } = await parseBody(c.req.raw, verifyEmailInput);
    const account = await verifyEmail(c.env, callerOf(c), code);
    return c.json(await sessionUserFor(c.env, account));
  })
  // Always the same answer, so nobody can use this to find out which emails have accounts.
  .post("/password/forgot", rateLimit("AUTH_LIMITER", "password-forgot"), async (c) => {
    const { email } = await parseBody(c.req.raw, forgotPasswordInput);
    c.executionCtx.waitUntil(
      sendResetCode(c.env, email, c.req.header("accept-language")).catch((error) =>
        console.error("password reset email failed", error),
      ),
    );
    return c.body(null, 204);
  })
  .post(
    "/password/reset",
    rateLimit("AUTH_LIMITER", "password-reset"),
    checkDevice,
    rateLimitByEmail("AUTH_LIMITER", "password-reset-email"),
    async (c) => {
      const { email, code, password } = await parseBody(c.req.raw, resetPasswordInput);
      const account = await resetPasswordWithCode(c.env, email, code, password);
      const { tokens } = await startSession(c, account.id);
      return c.json(withTokens(await sessionUserFor(c.env, account), tokens));
    },
  )
  .post(
    "/sign-in",
    rateLimit("AUTH_LIMITER", "sign-in"),
    checkDevice,
    rateLimitByEmail("AUTH_LIMITER", "sign-in-email"),
    async (c) => {
      const input = await parseBody(c.req.raw, signInInput);
      const account = await signIn(c.env, input);
      const { cancelled, tokens } = await startSession(c, account.id);
      return c.json(withTokens(await signedInUser(c.env, account, cancelled), tokens));
    },
  )
  // Public settings the app needs: Google (hidden when not set up) and where photos load from.
  .get("/config", (c) =>
    c.json({ google: googleConfig(c.env), photoCdn: photoCdnUrl(c.env) }, 200, {
      "Cache-Control": "public, max-age=300",
    }),
  )
  .post("/google", rateLimit("AUTH_LIMITER", "google"), checkDevice, async (c) => {
    const { idToken } = await parseBody(c.req.raw, googleSignInInput);
    const { account, eventId } = await signInWithGoogle(c.env, idToken);
    if (eventId) c.executionCtx.waitUntil(relayOutbox(c.env, "AUTH_DB", [eventId]).catch(() => undefined));
    const { cancelled, tokens } = await startSession(c, account.id);
    return c.json(withTokens(await signedInUser(c.env, account, cancelled), tokens), eventId ? 201 : 200);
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
  .post("/passkeys/sign-in/verify", rateLimit("AUTH_LIMITER", "passkey"), checkDevice, async (c) => {
    const { response } = await parseBody(c.req.raw, credentialBody);
    const account = await signInWithPasskey(
      c.env,
      relyingParty(c),
      takeChallengeCookie(c),
      response as unknown as AuthenticationResponseJSON,
    );
    const { cancelled, tokens } = await startSession(c, account.id);
    return c.json(withTokens(await signedInUser(c.env, account, cancelled), tokens));
  })
  // Delete my account (ADR 0043): an emailed code, then a 30-day wait.
  .post("/delete/code", requireCaller, rateLimit("AUTH_LIMITER", "delete-code"), async (c) => {
    await sendDeleteCode(c.env, callerOf(c).accountId, c.req.header("accept-language"));
    return c.json({ sent: true });
  })
  .post("/delete", requireCaller, rateLimit("AUTH_LIMITER", "delete"), async (c) => {
    const { code } = await parseBody(c.req.raw, verifyEmailInput);
    const deleteAfter = await confirmDeletion(c.env, callerOf(c).accountId, code);
    c.header("Set-Cookie", clearSessionCookie(isSecure(c.req.url)));
    c.header("Clear-Site-Data", CLEAR_CACHE);
    return c.json({ deleteAfter });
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
    if (caller) await revokeSession(c.env, caller.accountId, caller.sessionId);
    c.header("Set-Cookie", clearSessionCookie(isSecure(c.req.url)));
    c.header("Clear-Site-Data", CLEAR_CACHE);
    return c.body(null, 204);
  })
  .get("/session", requireCaller, async (c) => c.json(await currentSessionUser(c.env, callerOf(c))))
  // Phone apps (ADR 0074): a new token pair for a refresh token, sent from the same phone.
  .post(
    "/token/refresh",
    // Per IP, looser (60 a minute in production) so phones behind one carrier IP are fine, and
    // per refresh token (10 a minute) so one phone can't loop (ADR 0074).
    rateLimit("WRITE_LIMITER", "token-refresh-ip"),
    rateLimitByRefreshToken("AUTH_LIMITER", "token-refresh"),
    async (c) => {
      const { refreshToken } = await parseBody(c.req.raw, refreshTokenInput);
      const deviceId = c.req.header(DEVICE_ID_HEADER) ?? "";
      c.header("Cache-Control", "no-store");
      return c.json(await refreshAppTokens(c.env, refreshToken, deviceId));
    },
  )
  // Where I am signed in (browsers and phones), and signing one of them out.
  .get("/devices", requireCaller, async (c) => {
    const caller = callerOf(c);
    return c.json(await listDevices(c.env, caller.accountId, caller.sessionId));
  })
  .delete("/devices/:id", requireCaller, rateLimit("AUTH_LIMITER", "devices"), async (c) => {
    await revokeDevice(c.env, callerOf(c).accountId, c.req.param("id"));
    return c.body(null, 204);
  });

/**
 * Opens the session. Browsers get an HttpOnly cookie; a phone app that asks with
 * `X-Revo-Session: token` gets an access and a refresh token in the answer instead (ADR 0074).
 */
async function startSession(
  c: Context<AppEnv>,
  accountId: string,
): Promise<{ cancelled: boolean; tokens: AppTokens | null }> {
  if (c.req.header(SESSION_MODE_HEADER) === "token") {
    const { tokens, cancelled } = await openAppSession(
      c.env,
      accountId,
      appDevice(c),
      c.req.header("user-agent"),
    );
    c.header("Cache-Control", "no-store");
    return { cancelled, tokens };
  }
  const { token, cancelled } = await openSession(c.env, accountId, c.req.header("user-agent"));
  c.header("Set-Cookie", serializeSessionCookie(token, cookieOptions(c.req.url)), { append: true });
  return { cancelled, tokens: null };
}

/** The phone's id and name from its headers (the name is URI-encoded so any language fits). */
function appDevice(c: Context<AppEnv>): AppDeviceInput {
  let name: string;
  try {
    name = decodeURIComponent(c.req.header(DEVICE_NAME_HEADER) ?? "");
  } catch {
    name = "";
  }
  try {
    return parseValue({ id: c.req.header(DEVICE_ID_HEADER) ?? "", name: name || "Phone" }, appDeviceInput);
  } catch {
    throw ApiError.validation({ device: "device.invalid" });
  }
}

/** In token mode, a missing or bad device is refused before anything is done (no half sign-up). */
async function checkDevice(c: Context<AppEnv>, next: Next) {
  if (c.req.header(SESSION_MODE_HEADER) === "token") appDevice(c);
  await next();
}

/** The signed-in person, plus the tokens when a phone app asked for them. */
function withTokens<T extends object>(user: T, tokens: AppTokens | null): T | (T & { tokens: AppTokens }) {
  return tokens ? { ...user, tokens } : user;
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
