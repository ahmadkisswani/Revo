import { adminRole } from "../admin/roles";
import { SESSION_MODE_HEADER, SESSION_TOKEN_HEADER } from "@revo/contracts";
import {
  forgotPasswordInput,
  googleSignInInput,
  resetPasswordInput,
  type SessionUser,
  signInInput,
  signUpInput,
  verifyEmailInput,
} from "@revo/contracts";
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
import { ApiError } from "../../lib/errors";
import { parseBody } from "../../lib/validation";
import { rateLimit, rateLimitByEmail } from "../../middleware/rate-limit";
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
import { checkCode, deleteCodes, issueCode, languageOf } from "./email-codes";
import { cancelDeletionIfPending, requestDeletion } from "./deletion";
import {
  createSession,
  findAccount,
  findAccountByEmail,
  markEmailVerified,
  resetPassword,
  revokeSession,
  signIn,
  signUp,
  toSessionUser,
} from "./service";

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

    // The confirmation code goes out in the background; "Send again" covers a failure.
    if (!account.email_verified)
      c.executionCtx.waitUntil(
        issueCode(c.env, account, "verify", languageOf(c.req.header("accept-language"))).catch((error) =>
          console.error("sign-up email failed", error),
        ),
      );

    await startSession(c, account.id);
    return c.json(await sessionUser(c, account), 201);
  })
  // Sends a new confirmation code (at most once a minute and 5 times an hour).
  .post("/email/code", requireCaller, rateLimit("AUTH_LIMITER", "email-code"), async (c) => {
    const caller = callerOf(c);
    if (caller.emailVerified) return c.body(null, 204);
    const sent = await issueCode(
      c.env,
      { id: caller.accountId, email: caller.email },
      "verify",
      languageOf(c.req.header("accept-language")),
    );
    if (!sent) throw ApiError.validation({ code: "code.wait" });
    return c.body(null, 204);
  })
  .post("/email/verify", requireCaller, rateLimit("AUTH_LIMITER", "email-verify"), async (c) => {
    const { code } = await parseBody(c.req.raw, verifyEmailInput);
    const caller = callerOf(c);
    if (!caller.emailVerified) {
      await checkCode(c.env, caller.accountId, "verify", code);
      await markEmailVerified(c.env, caller.accountId, [deleteCodes(c.env, caller.accountId)]);
    }
    const account = await findAccount(c.env, caller.accountId);
    if (!account) throw ApiError.unauthenticated();
    return c.json(await sessionUser(c, account));
  })
  // Always the same answer, so nobody can use this to find out which emails have accounts.
  .post("/password/forgot", rateLimit("AUTH_LIMITER", "password-forgot"), async (c) => {
    const { email } = await parseBody(c.req.raw, forgotPasswordInput);
    const language = languageOf(c.req.header("accept-language"));
    c.executionCtx.waitUntil(
      findAccountByEmail(c.env, email)
        .then((account) => (account ? issueCode(c.env, account, "reset", language) : false))
        .catch((error) => console.error("password reset email failed", error)),
    );
    return c.body(null, 204);
  })
  .post(
    "/password/reset",
    rateLimit("AUTH_LIMITER", "password-reset"),
    rateLimitByEmail("AUTH_LIMITER", "password-reset-email"),
    async (c) => {
      const { email, code, password } = await parseBody(c.req.raw, resetPasswordInput);
      const account = await findAccountByEmail(c.env, email);
      // An unknown email gets the same answer as an account with no code.
      if (!account) throw ApiError.validation({ code: "code.expired" });
      await checkCode(c.env, account.id, "reset", code);
      await resetPassword(c.env, account.id, password, [deleteCodes(c.env, account.id)]);
      await startSession(c, account.id);
      return c.json(await sessionUser(c, { ...account, email_verified: 1 }));
    },
  )
  .post(
    "/sign-in",
    rateLimit("AUTH_LIMITER", "sign-in"),
    rateLimitByEmail("AUTH_LIMITER", "sign-in-email"),
    async (c) => {
      const input = await parseBody(c.req.raw, signInInput);
      const account = await signIn(c.env, input);
      const cancelled = await startSession(c, account.id);
      return c.json({
        ...(await sessionUser(c, account)),
        ...(cancelled ? { deletionCancelled: true } : {}),
      });
    },
  )
  // Public settings the app needs: Google (hidden when not set up) and where photos load from.
  .get("/config", (c) =>
    c.json({ google: googleConfig(c.env), photoCdn: photoCdnUrl(c.env) }, 200, {
      "Cache-Control": "public, max-age=300",
    }),
  )
  .post("/google", rateLimit("AUTH_LIMITER", "google"), async (c) => {
    const { idToken } = await parseBody(c.req.raw, googleSignInInput);
    const { account, eventId } = await signInWithGoogle(c.env, idToken);
    if (eventId) c.executionCtx.waitUntil(relayOutbox(c.env, "AUTH_DB", [eventId]).catch(() => undefined));
    const cancelled = await startSession(c, account.id);
    return c.json(
      { ...(await sessionUser(c, account)), ...(cancelled ? { deletionCancelled: true } : {}) },
      eventId ? 201 : 200,
    );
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
    const cancelled = await startSession(c, account.id);
    return c.json({ ...(await sessionUser(c, account)), ...(cancelled ? { deletionCancelled: true } : {}) });
  })
  // Delete my account (ADR 0043): an emailed code, then a 30-day wait.
  .post("/delete/code", requireCaller, rateLimit("AUTH_LIMITER", "delete-code"), async (c) => {
    const account = await findAccount(c.env, callerOf(c).accountId);
    if (!account) throw ApiError.unauthenticated();
    const sent = await issueCode(c.env, account, "delete", languageOf(c.req.header("accept-language")));
    if (!sent) throw ApiError.rateLimited();
    return c.json({ sent: true });
  })
  .post("/delete", requireCaller, rateLimit("AUTH_LIMITER", "delete"), async (c) => {
    const { code } = await parseBody(c.req.raw, verifyEmailInput);
    const me = callerOf(c).accountId;
    await checkCode(c.env, me, "delete", code);
    const deleteAfter = await requestDeletion(c.env, me);
    c.header("Set-Cookie", clearSessionCookie(isSecure(c.req.url)));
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
    if (caller) await revokeSession(c.env, caller.sessionId);
    c.header("Set-Cookie", clearSessionCookie(isSecure(c.req.url)));
    return c.body(null, 204);
  })
  .get("/session", requireCaller, async (c) => {
    const caller = callerOf(c);
    const user: SessionUser = {
      id: caller.accountId,
      email: caller.email,
      username: caller.username,
      displayName: caller.displayName,
      emailVerified: caller.emailVerified,
      suspendedUntil: await c.env.MODERATION.suspendedUntil(caller.accountId),
    };
    const role = await adminRole(c.env, { id: caller.accountId, email: caller.email });
    user.isAdmin = role !== null;
    user.adminRole = role;
    return c.json(user);
  });

/** The signed-in person as the app sees them, with any suspension (ADR 0016). */
async function sessionUser(c: Context<AppEnv>, account: Parameters<typeof toSessionUser>[0]) {
  return toSessionUser(account, await c.env.MODERATION.suspendedUntil(account.id));
}

/**
 * Password, passkey and Google sign-in all end here: one kind of Revo session. Signing in while
 * the account waits to be deleted cancels the deletion (ADR 0043); returns whether it did.
 */
async function startSession(c: Context<AppEnv>, accountId: string): Promise<boolean> {
  const cancelled = await cancelDeletionIfPending(c.env, accountId);
  const token = await createSession(c.env, accountId, c.req.header("user-agent"));
  // Phone apps ask for the token itself (ADR 0026); browsers get it as an HttpOnly cookie.
  if (c.req.header(SESSION_MODE_HEADER) === "token") {
    c.header(SESSION_TOKEN_HEADER, token);
    c.header("Cache-Control", "no-store");
    return cancelled;
  }
  c.header("Set-Cookie", serializeSessionCookie(token, cookieOptions(c.req.url)), { append: true });
  return cancelled;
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
