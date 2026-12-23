import {
  DEFAULT_PUSH_PREFS,
  PUSH_GROUP,
  type PushKind,
  type PushLatest,
  type PushPrefs,
} from "@revo/contracts";
import { isPushEndpoint, publicKeyOf, vapidAuthorization } from "./vapid";

export interface PushEnv {
  ALERTS_DB: D1Database;
  /** P-256 private key as JWK (a secret). Without it, nothing is sent. */
  VAPID_PRIVATE_JWK?: string;
  /** Who runs the pushes (a URL or mailto), as push services ask. */
  VAPID_SUBJECT?: string;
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
  const db = env.ALERTS_DB;
  await db.batch([
    // A device that moves to another account belongs to the new one.
    db
      .prepare(
        "INSERT INTO push_subscriptions (endpoint, account_id, created_at) VALUES (?, ?, ?) ON CONFLICT (endpoint) DO UPDATE SET account_id = excluded.account_id, created_at = excluded.created_at",
      )
      .bind(endpoint, me, now()),
    db
      .prepare(
        `DELETE FROM push_subscriptions WHERE account_id = ?1 AND endpoint NOT IN
           (SELECT endpoint FROM push_subscriptions WHERE account_id = ?1 ORDER BY created_at DESC LIMIT ${MAX_DEVICES})`,
      )
      .bind(me),
  ]);
  return true;
}

export async function unsubscribe(env: PushEnv, me: string, endpoint: string): Promise<void> {
  await env.ALERTS_DB.prepare("DELETE FROM push_subscriptions WHERE endpoint = ? AND account_id = ?")
    .bind(endpoint, me)
    .run();
}

export async function getPrefs(env: PushEnv, me: string): Promise<PushPrefs> {
  const row = await env.ALERTS_DB.prepare("SELECT prefs FROM push_settings WHERE account_id = ?")
    .bind(me)
    .first<{ prefs: string }>();
  return { ...DEFAULT_PUSH_PREFS, ...(row ? (JSON.parse(row.prefs) as Partial<PushPrefs>) : {}) };
}

export async function savePrefs(env: PushEnv, me: string, prefs: PushPrefs): Promise<void> {
  await env.ALERTS_DB.prepare(
    "INSERT INTO push_settings (account_id, prefs, updated_at) VALUES (?, ?, ?) ON CONFLICT (account_id) DO UPDATE SET prefs = excluded.prefs, updated_at = excluded.updated_at",
  )
    .bind(me, JSON.stringify(prefs), now())
    .run();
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
  const db = env.ALERTS_DB;
  const at = now();
  await db.batch(
    people.map((id) =>
      db
        .prepare(
          `INSERT INTO push_latest (account_id, kind, actor, url, extra, created_at) VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT (account_id, kind) DO UPDATE SET actor = excluded.actor, url = excluded.url, extra = excluded.extra, created_at = excluded.created_at`,
        )
        .bind(
          id,
          notice.kind,
          (notice.actor ?? "").slice(0, 80),
          notice.url,
          (notice.extra ?? "").slice(0, 80),
          at,
        ),
    ),
  );
  if (!env.VAPID_PRIVATE_JWK) return;
  await Promise.allSettled(people.map((id) => pushTo(env, id, notice.kind)));
}

async function pushTo(env: PushEnv, id: string, kind: PushKind): Promise<void> {
  const group = PUSH_GROUP[kind];
  const prefs = await getPrefs(env, id);
  if (group !== "account" && (!prefs[group] || isQuiet(prefs))) return;
  const db = env.ALERTS_DB;
  // Claim the slot: only one push per group in the spacing window.
  const since = new Date(Date.now() - (SPACING[group] ?? 0) * 1000).toISOString();
  const claimed = await db
    .prepare(
      "UPDATE push_latest SET pushed_at = ? WHERE account_id = ? AND kind = ? AND (pushed_at IS NULL OR pushed_at <= ?)",
    )
    .bind(now(), id, kind, since)
    .run();
  if (claimed.meta.changes === 0) return;
  const { results } = await db
    .prepare("SELECT endpoint FROM push_subscriptions WHERE account_id = ?")
    .bind(id)
    .all<{ endpoint: string }>();
  await Promise.allSettled(
    results.map((row) => send(env, row.endpoint, kind === "message" ? "high" : "normal")),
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
        env.VAPID_SUBJECT ?? "mailto:noreply@ahmadkisswani.site",
      ),
      TTL: "86400",
      Urgency: urgency,
      "Content-Length": "0",
    },
  });
  // Gone: the person turned notifications off or removed the app.
  if (res.status === 404 || res.status === 410) {
    await env.ALERTS_DB.prepare("DELETE FROM push_subscriptions WHERE endpoint = ?").bind(endpoint).run();
  } else if (!res.ok) {
    console.warn(
      JSON.stringify({ msg: "push failed", status: res.status, host: new URL(endpoint).hostname }),
    );
  }
}

export async function latest(env: PushEnv, me: string): Promise<PushLatest | null> {
  const row = await env.ALERTS_DB.prepare(
    "SELECT kind, actor, url, extra, created_at FROM push_latest WHERE account_id = ? ORDER BY created_at DESC LIMIT 1",
  )
    .bind(me)
    .first<{ kind: PushKind; actor: string; url: string; extra: string; created_at: string }>();
  return row
    ? { kind: row.kind, actor: row.actor, url: row.url, extra: row.extra, at: row.created_at }
    : null;
}
