import type { SessionUser, SignInInput, SignUpInput } from "@revo/contracts";
import type { Env } from "../../env";
import type { UserRegistered } from "../../events";
import { hashPassword, newId, randomToken, sha256Hex, verifyPassword } from "../../lib/crypto";
import { ApiError } from "../../lib/errors";
import { nowIso } from "../../lib/time";
import { SESSION_TTL_MS } from "../../middleware/session";
import { outboxInsert } from "./outbox";

interface AccountRow {
  id: string;
  email: string;
  username: string;
  display_name: string;
  password_hash: string;
}

const WRONG_LOGIN = "Email or password is wrong";

function pepperOf(env: Env): string {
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

export function toSessionUser(
  row: Pick<AccountRow, "id" | "email" | "username" | "display_name">,
): SessionUser {
  return { id: row.id, email: row.email, username: row.username, displayName: row.display_name };
}

export async function signUp(env: Env, input: SignUpInput) {
  const existing = await env.AUTH_DB.prepare("SELECT 1 FROM accounts WHERE email = ?")
    .bind(input.email)
    .first();
  if (existing) {
    throw ApiError.conflict("An account with this email already exists", {
      email: "This email already has an account. Try signing in.",
    });
  }

  const passwordHash = await hashPassword(input.password, pepperOf(env));
  const createdAt = nowIso();

  for (let attempt = 0; attempt < 5; attempt++) {
    const account = {
      id: newId(),
      email: input.email,
      username: usernameFrom(input.displayName),
      display_name: input.displayName,
    };
    const event: UserRegistered = {
      id: newId(),
      type: "user.registered",
      version: 1,
      occurredAt: createdAt,
      data: { accountId: account.id, username: account.username, displayName: account.display_name },
    };
    try {
      // D1 runs a batch as one transaction: the account and its event are saved together or not at all.
      await env.AUTH_DB.batch([
        env.AUTH_DB.prepare(
          "INSERT INTO accounts (id, email, username, display_name, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)",
        ).bind(account.id, account.email, account.username, account.display_name, passwordHash, createdAt),
        outboxInsert(env.AUTH_DB, event),
      ]);
      return { account, eventId: event.id };
    } catch (error) {
      const message = String(error);
      if (message.includes("accounts.email")) {
        throw ApiError.conflict("An account with this email already exists", {
          email: "This email already has an account. Try signing in.",
        });
      }
      if (!message.includes("accounts.username")) throw error;
      // Rare username collision: try another suffix.
    }
  }
  throw new Error("Could not allocate a username");
}

export async function signIn(env: Env, input: SignInInput) {
  const row = await env.AUTH_DB.prepare(
    "SELECT id, email, username, display_name, password_hash FROM accounts WHERE email = ?",
  )
    .bind(input.email)
    .first<AccountRow>();

  const pepper = pepperOf(env);
  if (!row) {
    // Same work as a real check, so the response time does not reveal which emails exist.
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
  await env.AUTH_DB.prepare(
    "INSERT INTO sessions (id, account_id, token_hash, created_at, last_seen_at, expires_at, user_agent) VALUES (?, ?, ?, ?, ?, ?, ?)",
  )
    .bind(
      newId(),
      accountId,
      await sha256Hex(token),
      now,
      now,
      new Date(Date.now() + SESSION_TTL_MS).toISOString(),
      userAgent?.slice(0, 200) ?? null,
    )
    .run();
  return token;
}

export async function revokeSession(env: Env, sessionId: string) {
  await env.AUTH_DB.prepare("UPDATE sessions SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL")
    .bind(nowIso(), sessionId)
    .run();
}

// Well-formed but matches no password; only used to spend the same time on unknown emails.
const DUMMY_HASH = "pbkdf2-sha256$100000$5m1i3Jm1bm5Zb3RyZWFs$0D2wkq1g0vYw8q3yYz9kq6kJx0Gm3vYb2l1k8q7y5Xc";
