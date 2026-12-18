import {
  createLocalJWKSet,
  createRemoteJWKSet,
  jwtVerify,
  type JSONWebKeySet,
  type JWTPayload,
  type JWTVerifyGetKey,
} from "jose";
import type { Env } from "../../env";
import { ApiError } from "../../lib/errors";
import { nowIso } from "../../lib/time";
import { NO_PASSWORD, createAccount } from "./service";

/** Google's public keys for Firebase ID tokens; jose caches them between requests. */
const FIREBASE_JWKS = createRemoteJWKSet(
  new URL("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"),
);

interface FirebaseClaims extends JWTPayload {
  email?: string;
  email_verified?: boolean;
  name?: string;
  auth_time?: number;
  firebase?: { sign_in_provider?: string };
}

const failed = (code = "google.failed") => ApiError.validation({ google: code });

/** The Firebase web settings, from Worker secrets. Null until all four are set. */
export function googleConfig(env: Env) {
  const { FIREBASE_API_KEY, FIREBASE_AUTH_DOMAIN, FIREBASE_PROJECT_ID, FIREBASE_APP_ID } = env;
  if (!FIREBASE_API_KEY || !FIREBASE_AUTH_DOMAIN || !FIREBASE_PROJECT_ID || !FIREBASE_APP_ID) return null;
  return {
    apiKey: FIREBASE_API_KEY,
    authDomain: FIREBASE_AUTH_DOMAIN,
    projectId: FIREBASE_PROJECT_ID,
    appId: FIREBASE_APP_ID,
  };
}

/**
 * Keys to check the token with. Local development and tests may add their own public key
 * (FIREBASE_TEST_JWKS) so tests can sign tokens; it is ignored outside development.
 */
function keysFor(env: Env): JWTVerifyGetKey {
  if (env.APP_ENV !== "development" || !env.FIREBASE_TEST_JWKS) return FIREBASE_JWKS;
  const set = JSON.parse(env.FIREBASE_TEST_JWKS) as JSONWebKeySet;
  const testKeys = createLocalJWKSet(set);
  const testKids = new Set(set.keys.map((key) => key.kid));
  return (header, token) =>
    testKids.has(header.kid) ? testKeys(header, token) : FIREBASE_JWKS(header, token);
}

/** Checks a Firebase ID token the way Firebase's documentation asks for. */
export async function verifyFirebaseToken(env: Env, idToken: string) {
  const projectId = env.FIREBASE_PROJECT_ID;
  if (!projectId) throw failed();
  let claims: FirebaseClaims;
  try {
    ({ payload: claims } = await jwtVerify<FirebaseClaims>(idToken, keysFor(env), {
      algorithms: ["RS256"],
      issuer: `https://securetoken.google.com/${projectId}`,
      audience: projectId,
      requiredClaims: ["sub", "iat", "exp", "auth_time"],
    }));
  } catch {
    throw failed();
  }
  const now = Math.floor(Date.now() / 1000);
  if (!claims.sub || (claims.auth_time ?? Infinity) > now + 60) throw failed();
  if (claims.firebase?.sign_in_provider !== "google.com") throw failed();
  if (!claims.email || claims.email_verified !== true) throw failed("google.emailNotVerified");
  return { subject: claims.sub, email: claims.email.toLowerCase(), name: claims.name?.trim() };
}

type AccountSummary = { id: string; email: string; username: string; display_name: string };

/**
 * Finds or creates the Revo account for a Google sign-in:
 * 1. This Google account was used before: the same Revo account.
 * 2. A Revo account has the same email: link it. Google has proved the email belongs to this
 *    person. If Revo never confirmed that email, someone else could have signed up with it
 *    first, so that account's password, passkeys and sessions are removed before linking.
 * 3. Otherwise a new account, made like a normal sign-up (profile through the outbox).
 */
export async function signInWithGoogle(
  env: Env,
  idToken: string,
): Promise<{ account: AccountSummary; eventId?: string }> {
  const google = await verifyFirebaseToken(env, idToken);

  const linked = await env.AUTH_DB.prepare(
    `SELECT a.id, a.email, a.username, a.display_name FROM identities i JOIN accounts a ON a.id = i.account_id
      WHERE i.provider = 'google' AND i.subject = ?`,
  )
    .bind(google.subject)
    .first<AccountSummary>();
  if (linked) return { account: linked };

  const now = nowIso();
  const existing = await env.AUTH_DB.prepare(
    "SELECT id, email, username, display_name, email_verified FROM accounts WHERE email = ?",
  )
    .bind(google.email)
    .first<AccountSummary & { email_verified: number }>();

  if (existing) {
    const takeOver =
      existing.email_verified === 1
        ? []
        : [
            env.AUTH_DB.prepare("UPDATE accounts SET password_hash = ? WHERE id = ?").bind(
              NO_PASSWORD,
              existing.id,
            ),
            env.AUTH_DB.prepare("DELETE FROM passkeys WHERE account_id = ?").bind(existing.id),
            env.AUTH_DB.prepare(
              "UPDATE sessions SET revoked_at = ? WHERE account_id = ? AND revoked_at IS NULL",
            ).bind(now, existing.id),
          ];
    await env.AUTH_DB.batch([
      ...takeOver,
      env.AUTH_DB.prepare("UPDATE accounts SET email_verified = 1 WHERE id = ?").bind(existing.id),
      env.AUTH_DB.prepare(
        "INSERT OR IGNORE INTO identities (provider, subject, account_id, email, created_at) VALUES ('google', ?, ?, ?, ?)",
      ).bind(google.subject, existing.id, google.email, now),
    ]);
    const { email_verified: _verified, ...account } = existing;
    return { account };
  }

  const displayName = (google.name || google.email.split("@")[0] || "Driver").slice(0, 50);
  return createAccount(
    env,
    { email: google.email, displayName, passwordHash: NO_PASSWORD, emailVerified: true },
    (accountId) => [
      env.AUTH_DB.prepare(
        "INSERT INTO identities (provider, subject, account_id, email, created_at) VALUES ('google', ?, ?, ?, ?)",
      ).bind(google.subject, accountId, google.email, now),
    ],
  );
}
