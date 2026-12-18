import type { Passkey } from "@revo/contracts";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type AuthenticatorTransportFuture,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import { isoBase64URL } from "@simplewebauthn/server/helpers";
import type { Caller, Env } from "../../env";
import { newId } from "../../lib/crypto";
import { ApiError } from "../../lib/errors";
import { nowIso } from "../../lib/time";
import { findAccount } from "./service";

export const CHALLENGE_TTL_MS = 5 * 60_000;
const RP_NAME = "Revo";

/** Where the ceremony runs: the page's own host is the passkey's "website". */
export interface RelyingParty {
  rpID: string;
  origins: string[];
}

interface PasskeyRow {
  id: string;
  account_id: string;
  public_key: string;
  counter: number;
  transports: string | null;
  device_name: string;
  backed_up: number;
  created_at: string;
  last_used_at: string | null;
}

const failed = (code = "passkey.failed") => ApiError.validation({ passkey: code });

function toPasskey(row: PasskeyRow): Passkey {
  return {
    id: row.id,
    name: row.device_name,
    synced: row.backed_up === 1,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at,
  };
}

/** A friendly name for the list on Me, from the browser that made the passkey. */
export function deviceName(userAgent: string | undefined): string {
  const ua = userAgent ?? "";
  if (/iPhone/.test(ua)) return "iPhone";
  if (/iPad/.test(ua)) return "iPad";
  if (/Android/.test(ua)) return "Android phone";
  if (/Macintosh|Mac OS X/.test(ua)) return "Mac";
  if (/Windows/.test(ua)) return "Windows PC";
  if (/CrOS/.test(ua)) return "Chromebook";
  if (/Linux/.test(ua)) return "Linux computer";
  return "Passkey";
}

async function saveChallenge(
  env: Env,
  challenge: string,
  purpose: "register" | "sign-in",
  accountId?: string,
) {
  const id = newId();
  const now = Date.now();
  await env.AUTH_DB.batch([
    // Old, unused challenges are swept on the way.
    env.AUTH_DB.prepare("DELETE FROM passkey_challenges WHERE expires_at < ?").bind(
      new Date(now).toISOString(),
    ),
    env.AUTH_DB.prepare(
      "INSERT INTO passkey_challenges (id, challenge, purpose, account_id, expires_at) VALUES (?, ?, ?, ?, ?)",
    ).bind(id, challenge, purpose, accountId ?? null, new Date(now + CHALLENGE_TTL_MS).toISOString()),
  ]);
  return id;
}

/** Takes a challenge out of the table: it can be used once, by the same purpose and person. */
async function useChallenge(
  env: Env,
  id: string | undefined,
  purpose: "register" | "sign-in",
  accountId?: string,
) {
  if (!id) throw failed("passkey.expired");
  const row = await env.AUTH_DB.prepare(
    "DELETE FROM passkey_challenges WHERE id = ? RETURNING challenge, purpose, account_id, expires_at",
  )
    .bind(id)
    .first<{ challenge: string; purpose: string; account_id: string | null; expires_at: string }>();
  if (!row || row.purpose !== purpose || row.expires_at < nowIso()) throw failed("passkey.expired");
  if (purpose === "register" && row.account_id !== accountId) throw failed("passkey.expired");
  return row.challenge;
}

export async function listPasskeys(env: Env, accountId: string): Promise<Passkey[]> {
  const { results } = await env.AUTH_DB.prepare(
    "SELECT * FROM passkeys WHERE account_id = ? ORDER BY created_at DESC",
  )
    .bind(accountId)
    .all<PasskeyRow>();
  return results.map(toPasskey);
}

export async function registrationOptions(env: Env, rp: RelyingParty, caller: Caller) {
  const existing = await env.AUTH_DB.prepare("SELECT id, transports FROM passkeys WHERE account_id = ?")
    .bind(caller.accountId)
    .all<{ id: string; transports: string | null }>();
  const options = await generateRegistrationOptions({
    rpName: RP_NAME,
    rpID: rp.rpID,
    userID: new TextEncoder().encode(caller.accountId),
    userName: caller.email,
    userDisplayName: caller.displayName,
    attestationType: "none",
    // Discoverable, so people can sign in without typing their email; the device must
    // check that it is really them (Face ID, fingerprint, PIN).
    authenticatorSelection: { residentKey: "required", userVerification: "required" },
    excludeCredentials: existing.results.map((row) => ({
      id: row.id,
      transports: row.transports ? (JSON.parse(row.transports) as AuthenticatorTransportFuture[]) : undefined,
    })),
  });
  const challengeId = await saveChallenge(env, options.challenge, "register", caller.accountId);
  return { options, challengeId };
}

export async function register(
  env: Env,
  rp: RelyingParty,
  caller: Caller,
  challengeId: string | undefined,
  response: RegistrationResponseJSON,
  userAgent: string | undefined,
): Promise<Passkey> {
  const expectedChallenge = await useChallenge(env, challengeId, "register", caller.accountId);
  let verification;
  try {
    verification = await verifyRegistrationResponse({
      response,
      expectedChallenge,
      expectedOrigin: rp.origins,
      expectedRPID: rp.rpID,
      requireUserVerification: true,
    });
  } catch {
    throw failed();
  }
  if (!verification.verified) throw failed();

  const { credential, credentialBackedUp } = verification.registrationInfo;
  const row: PasskeyRow = {
    id: credential.id,
    account_id: caller.accountId,
    public_key: isoBase64URL.fromBuffer(credential.publicKey),
    counter: credential.counter,
    transports: credential.transports ? JSON.stringify(credential.transports) : null,
    device_name: deviceName(userAgent),
    backed_up: credentialBackedUp ? 1 : 0,
    created_at: nowIso(),
    last_used_at: null,
  };
  try {
    await env.AUTH_DB.prepare(
      `INSERT INTO passkeys (id, account_id, public_key, counter, transports, device_name, backed_up, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        row.id,
        row.account_id,
        row.public_key,
        row.counter,
        row.transports,
        row.device_name,
        row.backed_up,
        row.created_at,
      )
      .run();
  } catch {
    // The same authenticator again.
    throw ApiError.conflict("This passkey is already saved", { passkey: "passkey.failed" });
  }
  return toPasskey(row);
}

export async function signInOptions(env: Env, rp: RelyingParty) {
  // No allowCredentials: the browser offers every passkey it has for this site, including
  // ones on a phone through a QR code.
  const options = await generateAuthenticationOptions({ rpID: rp.rpID, userVerification: "required" });
  const challengeId = await saveChallenge(env, options.challenge, "sign-in");
  return { options, challengeId };
}

/** Checks the signature with the saved public key and returns the account to sign in. */
export async function signInWithPasskey(
  env: Env,
  rp: RelyingParty,
  challengeId: string | undefined,
  response: AuthenticationResponseJSON,
) {
  const expectedChallenge = await useChallenge(env, challengeId, "sign-in");
  const row = await env.AUTH_DB.prepare("SELECT * FROM passkeys WHERE id = ?")
    .bind(response.id)
    .first<PasskeyRow>();
  if (!row) throw failed("passkey.unknown");

  let verification;
  try {
    verification = await verifyAuthenticationResponse({
      response,
      expectedChallenge,
      expectedOrigin: rp.origins,
      expectedRPID: rp.rpID,
      requireUserVerification: true,
      credential: {
        id: row.id,
        publicKey: isoBase64URL.toBuffer(row.public_key),
        counter: row.counter,
        transports: row.transports
          ? (JSON.parse(row.transports) as AuthenticatorTransportFuture[])
          : undefined,
      },
    });
  } catch {
    // Includes a signature counter that went backwards, a sign of a cloned authenticator.
    throw failed();
  }
  if (!verification.verified) throw failed();

  await env.AUTH_DB.prepare("UPDATE passkeys SET counter = ?, last_used_at = ? WHERE id = ?")
    .bind(verification.authenticationInfo.newCounter, nowIso(), row.id)
    .run();
  const account = await findAccount(env, row.account_id);
  if (!account) throw failed("passkey.unknown");
  return account;
}

export async function removePasskey(env: Env, accountId: string, id: string) {
  const result = await env.AUTH_DB.prepare("DELETE FROM passkeys WHERE id = ? AND account_id = ?")
    .bind(id, accountId)
    .run();
  // Someone else's passkey looks the same as one that does not exist.
  if (result.meta.changes === 0) throw ApiError.notFound("No such passkey");
}
