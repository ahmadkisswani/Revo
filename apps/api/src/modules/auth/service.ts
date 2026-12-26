import type { SessionUser, SignInInput, SignUpInput } from "@revo/contracts";
import type { Env } from "../../env";
import type { UserRegistered } from "../../events";
import { hashPassword, newId, randomToken, sha256Hex, verifyPassword } from "../../lib/crypto";
import { ApiError } from "../../lib/errors";
import { nowIso } from "../../lib/time";
import { SESSION_TTL_MS } from "../../middleware/session";
import { closeLive } from "../live/close";
import * as repo from "./repository";

type AccountSummary = repo.AccountSummary;

const WRONG_LOGIN = "Email or password is wrong";

export function pepperOf(env: Env): string {
  if (env.PASSWORD_PEPPER) return env.PASSWORD_PEPPER;
  if (env.APP_ENV === "development") return "development-only-pepper";
  // Fail closed: never hash production passwords without the secret.
  throw new Error("PASSWORD_PEPPER is not configured");
}

/** "Lina Haddad" -> "linahaddad4821". Names in other scripts fall back to "driver". */
export function usernameFrom(displayName: string): string {
  const base =
    displayName
      .normalize("NFKD")
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "")
      .slice(0, 16) || "driver";
  const suffix = String(crypto.getRandomValues(new Uint32Array(1))[0]! % 10_000).padStart(4, "0");
  return `${base}${suffix}`;
}

export function toSessionUser(row: AccountSummary, suspendedUntil: string | null): SessionUser {
  return {
    id: row.id,
    email: row.email,
    username: row.username,
    displayName: row.display_name,
    emailVerified: row.email_verified === 1,
    suspendedUntil,
  };
}

export async function signUp(env: Env, input: SignUpInput) {
  if (await repo.emailTaken(env, input.email)) {
    throw ApiError.conflict("An account with this email already exists", {
      email: "email.taken",
    });
  }
  return createAccount(env, {
    email: input.email,
    displayName: input.displayName,
    passwordHash: await hashPassword(input.password, pepperOf(env)),
    emailVerified: isDemoEmail(env, input.email),
    publicLinks: input.publicLinks,
  });
}

/** Staging's demo people (ADR 0015): their made-up addresses start confirmed. Never in production. */
export function isDemoEmail(env: Env, email: string): boolean {
  const domain = env.AUTO_VERIFY_EMAIL_DOMAIN?.toLowerCase();
  return env.APP_ENV !== "production" && !!domain && email.toLowerCase().endsWith(`@${domain}`);
}

/** Never a valid hash: accounts made through Google or a passkey have no password. */
export const NO_PASSWORD = "!none";

/**
 * Creates an account and its `user.registered` event in one transaction. Used by password
 * sign-up and by Google sign-in, so every new account gets a profile the same way.
 */
export async function createAccount(
  env: Env,
  input: {
    email: string;
    displayName: string;
    passwordHash: string;
    emailVerified: boolean;
    /** The public links choice from the sign-up form (ADR 0073); Google sign-up asks later. */
    publicLinks?: boolean;
  },
  google?: { subject: string; createdAt: string; photo: string | null },
) {
  const createdAt = nowIso();
  for (let attempt = 0; attempt < 5; attempt++) {
    const account: AccountSummary = {
      id: newId(),
      email: input.email,
      username: usernameFrom(input.displayName),
      display_name: input.displayName,
      email_verified: input.emailVerified ? 1 : 0,
    };
    const event: UserRegistered = {
      id: newId(),
      type: "user.registered",
      version: 1,
      occurredAt: createdAt,
      data: {
        accountId: account.id,
        username: account.username,
        displayName: account.display_name,
        ...(input.publicLinks === undefined ? {} : { publicLinks: input.publicLinks }),
      },
    };
    try {
      // One transaction: the account and its event (and a Google identity) are saved together or not at all.
      await repo.insertAccount(
        env,
        { ...account, password_hash: input.passwordHash, created_at: createdAt },
        event,
        google && { ...google, email: account.email },
      );
      return { account, eventId: event.id };
    } catch (error) {
      const message = String(error);
      if (message.includes("accounts.email")) {
        throw ApiError.conflict("An account with this email already exists", {
          email: "email.taken",
        });
      }
      if (!message.includes("accounts.username")) throw error;
      // Rare username collision: try another suffix.
    }
  }
  throw new Error("Could not allocate a username");
}

export async function findAccount(env: Env, accountId: string) {
  return repo.accountSummaryById(env, accountId);
}

export async function findAccountByEmail(env: Env, email: string) {
  return repo.accountSummaryByEmail(env, email);
}

/**
 * A right reset code proves the person owns the email, so: new password, email confirmed,
 * every old session signed out, and the code used up, all in one transaction.
 */
export async function resetPassword(env: Env, accountId: string, password: string) {
  await repo.savePasswordReset(env, accountId, await hashPassword(password, pepperOf(env)), nowIso());
}

/** Email confirmed and the code used up, in one transaction. */
export async function markEmailVerified(env: Env, accountId: string) {
  await repo.saveEmailVerified(env, accountId);
}

export async function signIn(env: Env, input: SignInInput) {
  const row = await repo.accountWithPasswordByEmail(env, input.email);

  const pepper = pepperOf(env);
  if (!row || row.password_hash === NO_PASSWORD) {
    // Same work as a real check, so the response time does not reveal which emails exist
    // or which accounts only use Google or passkeys.
    await verifyPassword(input.password, pepper, DUMMY_HASH);
    throw ApiError.unauthenticated(WRONG_LOGIN);
  }
  if (!(await verifyPassword(input.password, pepper, row.password_hash))) {
    throw ApiError.unauthenticated(WRONG_LOGIN);
  }
  return row;
}

/** Creates a session and returns the raw token for the cookie; only its hash is stored. */
export async function createSession(env: Env, accountId: string, userAgent: string | undefined) {
  const token = randomToken();
  const now = nowIso();
  await repo.insertSession(env, {
    id: newId(),
    accountId,
    tokenHash: await sha256Hex(token),
    now,
    expiresAt: new Date(Date.now() + SESSION_TTL_MS).toISOString(),
    userAgent: userAgent?.slice(0, 200) ?? null,
  });
  return token;
}

/** Signs one session out, and closes its live connection. */
export async function revokeSession(env: Env, accountId: string, sessionId: string) {
  await repo.revokeSessionRow(env, sessionId, nowIso());
  await closeLive(env, accountId, sessionId);
}

// Well-formed but matches no password; only used to spend the same time on unknown emails.
const DUMMY_HASH = "pbkdf2-sha256$100000$5m1i3Jm1bm5Zb3RyZWFs$0D2wkq1g0vYw8q3yYz9kq6kJx0Gm3vYb2l1k8q7y5Xc";
