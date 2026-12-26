import type { AppDeviceInput } from "@revo/contracts";
import { createAppSession } from "./app-tokens";
import { closeLive } from "../live/close";
import type { SessionUser } from "@revo/contracts";
import type { Caller, Env } from "../../env";
import { ApiError } from "../../lib/errors";
import { adminRole } from "../admin/roles";
import { cancelDeletionIfPending, requestDeletion } from "./deletion";
import { checkCode, issueCode, languageOf } from "./email-codes";
import type { AccountSummary } from "./repository";
import {
  createSession,
  findAccount,
  findAccountByEmail,
  markEmailVerified,
  resetPassword,
  toSessionUser,
} from "./service";

/**
 * What each /auth endpoint does, in one call (ADR 0056): the routes only parse, guard, call and
 * set cookies or headers.
 */

/** The signed-in person as the app sees them, with any suspension (ADR 0016). */
export async function sessionUserFor(env: Env, account: AccountSummary): Promise<SessionUser> {
  return toSessionUser(account, await env.MODERATION.suspendedUntil(account.id));
}

/** The same, with `deletionCancelled` when signing in cancelled a deletion (ADR 0043). */
export async function signedInUser(env: Env, account: AccountSummary, cancelled: boolean) {
  return { ...(await sessionUserFor(env, account)), ...(cancelled ? { deletionCancelled: true } : {}) };
}

/**
 * Password, passkey and Google sign-in all end here: one kind of Revo session. Signing in while
 * the account waits to be deleted cancels the deletion (ADR 0043). Returns the raw token and
 * whether it cancelled one.
 */
export async function openSession(env: Env, accountId: string, userAgent: string | undefined) {
  const cancelled = await cancelDeletionIfPending(env, accountId);
  const token = await createSession(env, accountId, userAgent);
  return { token, cancelled };
}

/** The same for a phone app (ADR 0074): tokens instead of a cookie. */
export async function openAppSession(
  env: Env,
  accountId: string,
  device: AppDeviceInput,
  userAgent: string | undefined,
) {
  const cancelled = await cancelDeletionIfPending(env, accountId);
  const tokens = await createAppSession(env, accountId, device, userAgent);
  return { tokens, cancelled };
}

/** Sends a new confirmation code; nothing to do when the email is already confirmed. */
export async function sendVerifyCode(env: Env, caller: Caller, acceptLanguage: string | undefined) {
  if (caller.emailVerified) return;
  const sent = await issueCode(
    env,
    { id: caller.accountId, email: caller.email },
    "verify",
    languageOf(acceptLanguage),
  );
  if (!sent) throw ApiError.validation({ code: "code.wait" });
}

/** Checks the code (unless already confirmed), confirms the email and returns the account. */
export async function verifyEmail(env: Env, caller: Caller, code: string) {
  if (!caller.emailVerified) {
    await checkCode(env, caller.accountId, "verify", code);
    await markEmailVerified(env, caller.accountId);
  }
  const account = await findAccount(env, caller.accountId);
  if (!account) throw ApiError.unauthenticated();
  return account;
}

/** Emails a reset code if the account exists; the caller answers the same either way. */
export async function sendResetCode(env: Env, email: string, acceptLanguage: string | undefined) {
  const account = await findAccountByEmail(env, email);
  return account ? issueCode(env, account, "reset", languageOf(acceptLanguage)) : false;
}

/** A right reset code sets the new password; returns the account (email now confirmed). */
export async function resetPasswordWithCode(env: Env, email: string, code: string, password: string) {
  const account = await findAccountByEmail(env, email);
  // An unknown email gets the same answer as an account with no code.
  if (!account) throw ApiError.validation({ code: "code.expired" });
  await checkCode(env, account.id, "reset", code);
  await resetPassword(env, account.id, password);
  // Every sign-in ended with the old password; so do their live connections.
  await closeLive(env, account.id, null);
  return { ...account, email_verified: 1 };
}

/** Emails the code that confirms deleting the account. */
export async function sendDeleteCode(env: Env, accountId: string, acceptLanguage: string | undefined) {
  const account = await findAccount(env, accountId);
  if (!account) throw ApiError.unauthenticated();
  const sent = await issueCode(env, account, "delete", languageOf(acceptLanguage));
  if (!sent) throw ApiError.rateLimited();
}

/** A right delete code starts the 30-day wait; returns when it ends. */
export async function confirmDeletion(env: Env, accountId: string, code: string): Promise<string> {
  await checkCode(env, accountId, "delete", code);
  const deleteAfter = await requestDeletion(env, accountId);
  await closeLive(env, accountId, null);
  return deleteAfter;
}

/** GET /auth/session: the caller, their suspension and admin role. */
export async function currentSessionUser(env: Env, caller: Caller): Promise<SessionUser> {
  const user: SessionUser = {
    id: caller.accountId,
    email: caller.email,
    username: caller.username,
    displayName: caller.displayName,
    emailVerified: caller.emailVerified,
    suspendedUntil: await env.MODERATION.suspendedUntil(caller.accountId),
  };
  const role = await adminRole(env, { id: caller.accountId, email: caller.email });
  user.isAdmin = role !== null;
  user.adminRole = role;
  return user;
}

/** After sign-up: the confirmation code, unless the email starts confirmed. Failures are logged ("Send again" covers them). */
export async function sendSignUpCode(env: Env, account: AccountSummary, acceptLanguage: string | undefined) {
  if (account.email_verified) return;
  await issueCode(env, account, "verify", languageOf(acceptLanguage)).catch((error) =>
    console.error("sign-up email failed", error),
  );
}
