import {
  DEFAULT_PUSH_PREFS,
  PUSH_GROUP,
  type PushKind,
  type PushLatest,
  type PushPrefs,
} from "@revo/contracts";
import { SITE } from "@revo/contracts/site";
import * as repo from "./repository";
import { isPushEndpoint, publicKeyOf, vapidAuthorization } from "./vapid";

export interface PushEnv {
  ALERTS_DB: D1Database;
  /** P-256 private key as JWK (a secret). Without it, nothing is sent. */
  VAPID_PRIVATE_JWK?: string;
  /** Which entry of config/site.json this Worker runs as (ADR 0084). Local development: staging's. */
  SITE_ENV?: string;
}

/** Who runs the pushes, as push services ask: the contact email from config/site.json (ADR 0084). */
export function vapidSubject(env: Pick<PushEnv, "SITE_ENV">): string {
  const site = env.SITE_ENV === "production" ? SITE.production : SITE.staging;
  return `mailto:${site.contactEmail}`;
}

const now = () => new Date().toISOString();
const MAX_DEVICES = 10;
/** Seconds between two pushes of one group: many likes in a row become one notification. */
const SPACING: Record<string, number> = {
  likes: 300,
  follows: 300,
  comments: 60,
  messages: 15,
  groups: 60,
  account: 0,
};

export function pushKey(env: PushEnv): string | null {
  return env.VAPID_PRIVATE_JWK ? publicKeyOf(env.VAPID_PRIVATE_JWK) : null;
}

export async function subscribe(env: PushEnv, me: string, endpoint: string): Promise<boolean> {
  if (!isPushEndpoint(endpoint)) return false;
  // A device that moves to another account belongs to the new one; keep the newest few.
  await repo.saveSubscription(env.ALERTS_DB, me, endpoint, now(), MAX_DEVICES);
  return true;
}

export async function unsubscribe(env: PushEnv, me: string, endpoint: string): Promise<void> {
  await repo.deleteSubscription(env.ALERTS_DB, me, endpoint);
}

export async function getPrefs(env: PushEnv, me: string): Promise<PushPrefs> {
  const saved = await repo.prefsJson(env.ALERTS_DB, me);
  return { ...DEFAULT_PUSH_PREFS, ...(saved ? (JSON.parse(saved) as Partial<PushPrefs>) : {}) };
}

export async function savePrefs(env: PushEnv, me: string, prefs: PushPrefs): Promise<void> {
  await repo.savePrefsJson(env.ALERTS_DB, me, JSON.stringify(prefs), now());
}

/** Night-time quiet hours in the person's own time zone. */
export function isQuiet(prefs: PushPrefs, at = new Date()): boolean {
  if (!prefs.quiet) return false;
  const hour = Math.floor(((at.getUTCHours() * 60 + at.getUTCMinutes() + prefs.tzOffset + 1440) % 1440) / 60);
  const { quietFrom: from, quietTo: to } = prefs;
  return from <= to ? hour >= from && hour < to : hour >= from || hour < to;
}

export interface Notice {
  kind: PushKind;
  actor?: string;
  url: string;
  extra?: string;
}

/** Records the newest notice for each person, then pushes to their devices if they want it. */
export async function notify(env: PushEnv, ids: string[], notice: Notice): Promise<void> {
  const people = [...new Set(ids)];
  if (people.length === 0) return;
  await repo.saveLatest(
    env.ALERTS_DB,
    people,
    {
      kind: notice.kind,
      actor: (notice.actor ?? "").slice(0, 80),
      url: notice.url,
      extra: (notice.extra ?? "").slice(0, 80),
    },
    now(),
  );
  if (!env.VAPID_PRIVATE_JWK) return;
  await Promise.allSettled(people.map((id) => pushTo(env, id, notice.kind)));
}

async function pushTo(env: PushEnv, id: string, kind: PushKind): Promise<void> {
  const group = PUSH_GROUP[kind];
  const prefs = await getPrefs(env, id);
  if (group !== "account" && (!prefs[group] || isQuiet(prefs))) return;
  // Claim the slot: only one push per group in the spacing window.
  const since = new Date(Date.now() - (SPACING[group] ?? 0) * 1000).toISOString();
  if (!(await repo.claimPushSlot(env.ALERTS_DB, id, kind, now(), since))) return;
  const endpoints = await repo.subscriptionEndpoints(env.ALERTS_DB, id);
  await Promise.allSettled(
    endpoints.map((endpoint) => send(env, endpoint, kind === "message" ? "high" : "normal")),
  );
}

/** A push with no body: the device wakes up and asks /push/latest what happened. */
async function send(env: PushEnv, endpoint: string, urgency: "high" | "normal"): Promise<void> {
  if (!isPushEndpoint(endpoint) || !env.VAPID_PRIVATE_JWK) return;
  const res = await fetch(endpoint, {
    method: "POST",
    headers: {
      Authorization: await vapidAuthorization(
        endpoint,
        env.VAPID_PRIVATE_JWK,
        vapidSubject(env),
      ),
      TTL: "86400",
      Urgency: urgency,
      "Content-Length": "0",
    },
  });
  // Gone: the person turned notifications off or removed the app.
  if (res.status === 404 || res.status === 410) {
    await repo.deleteEndpoint(env.ALERTS_DB, endpoint);
  } else if (!res.ok) {
    console.warn(
      JSON.stringify({ msg: "push failed", status: res.status, host: new URL(endpoint).hostname }),
    );
  }
}

export async function latest(env: PushEnv, me: string): Promise<PushLatest | null> {
  const row = await repo.newestNotice(env.ALERTS_DB, me);
  return row
    ? { kind: row.kind, actor: row.actor, url: row.url, extra: row.extra, at: row.created_at }
    : null;
}

// ---------------------------------------------------------------- phone app push tokens (ADR 0080)

export interface DeviceToken {
  deviceId: string;
  sessionId: string;
  platform: "android" | "ios";
  token: string;
}

/**
 * Saves this phone's push token for this person and sign-in. False when the phone id belongs to
 * another account (never taken over). Sending through Firebase comes later.
 */
export function saveDevice(env: PushEnv, me: string, device: DeviceToken): Promise<boolean> {
  return repo.savePushDevice(env.ALERTS_DB, { ...device, accountId: me }, now());
}

/** A page of the sign-ins that phones were saved with (the API checks which ended). */
export function deviceSessions(env: PushEnv, after: string, limit: number): Promise<string[]> {
  return repo.pushDeviceSessions(env.ALERTS_DB, after, limit);
}

/** These sign-ins ended (expired or gone): their phones get no more pushes. */
export function forgetSessions(env: PushEnv, sessionIds: string[]): Promise<void> {
  return repo.deletePushDevicesOfSessions(env.ALERTS_DB, sessionIds);
}

export function deviceOn(env: PushEnv, me: string, deviceId: string): Promise<boolean> {
  return repo.hasPushDevice(env.ALERTS_DB, me, deviceId);
}

export function removeDevice(env: PushEnv, me: string, deviceId: string): Promise<void> {
  return repo.deletePushDevice(env.ALERTS_DB, me, deviceId);
}

/** A sign-in ended (signed out, or ended from another device): its phone gets no more pushes. */
export function forgetSession(env: PushEnv, sessionId: string): Promise<void> {
  return repo.deletePushDevicesOfSession(env.ALERTS_DB, sessionId);
}

/** Every sign-in of the account ended (new password, account deletion asked): its phones are forgotten. */
export function forgetPhones(env: PushEnv, me: string): Promise<void> {
  return repo.deletePhonesOfAccount(env.ALERTS_DB, me);
}

/** The account is erased: all its phones are forgotten. */
export async function forgetAccount(env: PushEnv, me: string): Promise<void> {
  await repo.deletePushDevicesOfAccount(env.ALERTS_DB, me);
}
