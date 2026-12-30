import type { AlertKind, PushKind } from "@revo/contracts";
import { newId, nowIso } from "@revo/server-kit";

/** All SQL of the alerts service (layers rule, ADR 0052). No rules here: the service decides. */

export interface AlertRow {
  id: string;
  kind: AlertKind;
  actor_id: string;
  actor_name: string;
  post_id: string | null;
  snippet: string | null;
  group_id?: string | null;
  group_name?: string | null;
  created_at: string;
  read_at: string | null;
}

export interface NewAlert {
  recipient: string;
  kind: AlertKind;
  actorId: string;
  actorName: string;
  postId: string | null;
  snippet: string | null;
  dedupe: string;
}

const COLUMNS = "id, kind, actor_id, actor_name, post_id, snippet, created_at, read_at";

/** Marks the event done and writes its alerts in one batch. Returns, per alert, whether it was new. */
export async function insertEventAlerts(
  db: D1Database,
  eventId: string,
  occurredAt: string,
  alerts: NewAlert[],
): Promise<boolean[]> {
  const written = await db.batch([
    db
      .prepare("INSERT INTO processed_events (event_id, processed_at) VALUES (?, ?) ON CONFLICT DO NOTHING")
      .bind(eventId, nowIso()),
    ...alerts.map((alert) =>
      db
        .prepare(
          `INSERT INTO alerts (id, recipient_id, kind, actor_id, actor_name, post_id, snippet, dedupe_key, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (recipient_id, dedupe_key) DO NOTHING`,
        )
        .bind(
          newId(),
          alert.recipient,
          alert.kind,
          alert.actorId,
          alert.actorName,
          alert.postId,
          alert.snippet,
          alert.dedupe,
          occurredAt,
        ),
    ),
  ]);
  return alerts.map((_, i) => (written[i + 1]?.meta.changes ?? 0) > 0);
}

/** Both tables, newest first; each side reads only its own index (recipient, time). */
export async function alertsPage(
  db: D1Database,
  me: string,
  after: { createdAt: string; id: string } | null,
  limit: number,
): Promise<AlertRow[]> {
  const page = after ? "AND (created_at < ?2 OR (created_at = ?2 AND id < ?3))" : "";
  const { results } = await db
    .prepare(
      `SELECT * FROM (
         SELECT ${COLUMNS}, NULL AS group_id, NULL AS group_name FROM alerts WHERE recipient_id = ?1 ${page}
         UNION ALL
         SELECT id, kind, actor_id, actor_name, NULL, NULL, created_at, read_at, group_id, group_name
           FROM group_alerts WHERE recipient_id = ?1 ${page}
       ) ORDER BY created_at DESC, id DESC LIMIT ?4`,
    )
    .bind(me, after?.createdAt ?? "", after?.id ?? "", limit)
    .all<AlertRow>();
  return results;
}

export interface GroupedRow extends AlertRow {
  section: number;
  gkey: string;
  latest_at: string;
  people: number;
  pos: number;
}

/**
 * One page of groups, with the newest few alerts of each. The service gives every rule as data:
 * the moment the list is "as of", the day bounds of the sections, which kinds fold by post or all
 * together, how many alerts one group holds, and where the last page stopped.
 *
 * Sections: 0 = not read as of `asOf`, then read ones from `todayFrom`, from `weekFrom`, older.
 * A group = one section + one fold key + one block of `groupMax` alerts, newest first. Groups are
 * ordered by section, then their newest alert, then key — the cursor is a place in that order, so a
 * group is never split or repeated.
 *
 * Only the newest `lookBack` alerts (both tables together, up to `asOf`) are read (ADR 0058). Each
 * table is read through its (recipient, time) index in that index's order, so the read stops there
 * however many alerts a person has. `asOf` is fixed for all pages, so every page sees the same set.
 */
export async function groupedPage(
  db: D1Database,
  me: string,
  q: {
    asOf: string;
    todayFrom: string;
    weekFrom: string;
    foldByPost: AlertKind[];
    foldAll: AlertKind[];
    groupMax: number;
    after: { section: number; latestAt: string; key: string } | null;
    limit: number;
    members: number;
    lookBack: number;
  },
): Promise<GroupedRow[]> {
  const { results } = await db
    .prepare(
      `WITH a AS (
         SELECT * FROM (
           SELECT * FROM (
             SELECT ${COLUMNS}, NULL AS group_id, NULL AS group_name
               FROM alerts WHERE recipient_id = ?1 AND created_at <= ?2
               ORDER BY created_at DESC, id DESC LIMIT ?13)
           UNION ALL
           SELECT * FROM (
             SELECT id, kind, actor_id, actor_name, NULL, NULL, created_at, read_at, group_id, group_name
               FROM group_alerts WHERE recipient_id = ?1 AND created_at <= ?2
               ORDER BY created_at DESC, id DESC LIMIT ?13)
         ) ORDER BY created_at DESC, id DESC LIMIT ?13
       ),
       s AS (
         SELECT a.*,
           CASE WHEN read_at IS NULL OR read_at > ?2 THEN 0
                WHEN created_at >= ?3 THEN 1
                WHEN created_at >= ?4 THEN 2
                ELSE 3 END AS section,
           CASE WHEN kind IN (SELECT value FROM json_each(?5)) THEN kind || ':' || COALESCE(post_id, '')
                WHEN kind IN (SELECT value FROM json_each(?6)) THEN kind
                ELSE kind || ':' || id END AS fold
         FROM a
       ),
       n AS (
         SELECT s.*, ROW_NUMBER() OVER (PARTITION BY section, fold ORDER BY created_at DESC, id DESC) - 1 AS rn
         FROM s
       ),
       m AS (
         SELECT n.*, fold || ':' || CAST(rn / CAST(?7 AS INTEGER) AS INTEGER) AS gkey,
                rn % CAST(?7 AS INTEGER) AS pos
         FROM n
       ),
       g AS (
         SELECT section, gkey, MAX(created_at) AS latest_at, COUNT(DISTINCT actor_id) AS people
         FROM m GROUP BY section, gkey
       ),
       p AS (
         SELECT * FROM g
         WHERE section > CAST(?8 AS INTEGER)
            OR (section = CAST(?8 AS INTEGER) AND (latest_at < ?9 OR (latest_at = ?9 AND gkey < ?10)))
         ORDER BY section, latest_at DESC, gkey DESC
         LIMIT ?11
       )
       SELECT m.id, m.kind, m.actor_id, m.actor_name, m.post_id, m.snippet, m.group_id, m.group_name,
              m.created_at, m.read_at, m.pos, p.section, p.gkey, p.latest_at, p.people
       FROM p JOIN m ON m.section = p.section AND m.gkey = p.gkey AND m.pos < CAST(?12 AS INTEGER)
       ORDER BY p.section, p.latest_at DESC, p.gkey DESC, m.pos`,
    )
    .bind(
      me,
      q.asOf,
      q.todayFrom,
      q.weekFrom,
      JSON.stringify(q.foldByPost),
      JSON.stringify(q.foldAll),
      q.groupMax,
      q.after?.section ?? -1,
      q.after?.latestAt ?? "",
      q.after?.key ?? "",
      q.limit,
      q.members,
      q.lookBack,
    )
    .all<GroupedRow>();
  return results;
}

/**
 * Whether the person has more than `lookBack` alerts up to `asOf` (both tables together). Each table
 * reads at most `lookBack + 1` rows through its (recipient, time) index.
 */
export async function hasAlertsBeyond(
  db: D1Database,
  me: string,
  asOf: string,
  lookBack: number,
): Promise<boolean> {
  const row = await db
    .prepare(
      `SELECT COUNT(*) AS n FROM (
         SELECT * FROM (
           SELECT id FROM alerts WHERE recipient_id = ?1 AND created_at <= ?2
             ORDER BY created_at DESC, id DESC LIMIT ?3)
         UNION ALL
         SELECT * FROM (
           SELECT id FROM group_alerts WHERE recipient_id = ?1 AND created_at <= ?2
             ORDER BY created_at DESC, id DESC LIMIT ?3)
       )`,
    )
    .bind(me, asOf, lookBack + 1)
    .first<{ n: number }>();
  return (row?.n ?? 0) > lookBack;
}

export async function countUnread(db: D1Database, me: string): Promise<number> {
  const row = await db
    .prepare(
      `SELECT (SELECT COUNT(*) FROM alerts WHERE recipient_id = ?1 AND read_at IS NULL)
            + (SELECT COUNT(*) FROM group_alerts WHERE recipient_id = ?1 AND read_at IS NULL) AS n`,
    )
    .bind(me)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

export async function markRead(db: D1Database, me: string, at: string): Promise<void> {
  await db.batch([
    db.prepare("UPDATE alerts SET read_at = ? WHERE recipient_id = ? AND read_at IS NULL").bind(at, me),
    db.prepare("UPDATE group_alerts SET read_at = ? WHERE recipient_id = ? AND read_at IS NULL").bind(at, me),
  ]);
}

/** One group alert per person; returns, per person, whether it was new. */
export async function insertGroupAlerts(
  db: D1Database,
  people: string[],
  alert: {
    kind: "group_invite" | "group_request";
    actorId: string;
    actorName: string;
    groupId: string;
    groupName: string;
    dedupe: string;
  },
  at: string,
): Promise<boolean[]> {
  const written = await db.batch(
    people.map((id) =>
      db
        .prepare(
          `INSERT INTO group_alerts (id, recipient_id, kind, actor_id, actor_name, group_id, group_name, dedupe_key, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (recipient_id, dedupe_key) DO NOTHING`,
        )
        .bind(
          newId(),
          id,
          alert.kind,
          alert.actorId,
          alert.actorName,
          alert.groupId,
          alert.groupName,
          alert.dedupe,
          at,
        ),
    ),
  );
  return people.map((_, i) => (written[i]?.meta.changes ?? 0) > 0);
}

// ---------------------------------------------------------------- phone notifications (ADR 0032)

/** Saves a device for a person (a device that moves to another account belongs to the new one), keeping only their newest `keep`. */
export async function saveSubscription(
  db: D1Database,
  me: string,
  endpoint: string,
  at: string,
  keep: number,
): Promise<void> {
  await db.batch([
    db
      .prepare(
        "INSERT INTO push_subscriptions (endpoint, account_id, created_at) VALUES (?, ?, ?) ON CONFLICT (endpoint) DO UPDATE SET account_id = excluded.account_id, created_at = excluded.created_at",
      )
      .bind(endpoint, me, at),
    db
      .prepare(
        `DELETE FROM push_subscriptions WHERE account_id = ?1 AND endpoint NOT IN
           (SELECT endpoint FROM push_subscriptions WHERE account_id = ?1 ORDER BY created_at DESC LIMIT ?2)`,
      )
      .bind(me, keep),
  ]);
}

export async function deleteSubscription(db: D1Database, me: string, endpoint: string): Promise<void> {
  await db
    .prepare("DELETE FROM push_subscriptions WHERE endpoint = ? AND account_id = ?")
    .bind(endpoint, me)
    .run();
}

/** A device the push service says is gone, whoever it belonged to. */
export async function deleteEndpoint(db: D1Database, endpoint: string): Promise<void> {
  await db.prepare("DELETE FROM push_subscriptions WHERE endpoint = ?").bind(endpoint).run();
}

export async function subscriptionEndpoints(db: D1Database, me: string): Promise<string[]> {
  const { results } = await db
    .prepare("SELECT endpoint FROM push_subscriptions WHERE account_id = ?")
    .bind(me)
    .all<{ endpoint: string }>();
  return results.map((row) => row.endpoint);
}

/** The saved settings as JSON text, or null when the person never changed them. */
export async function prefsJson(db: D1Database, me: string): Promise<string | null> {
  const row = await db
    .prepare("SELECT prefs FROM push_settings WHERE account_id = ?")
    .bind(me)
    .first<{ prefs: string }>();
  return row?.prefs ?? null;
}

export async function savePrefsJson(db: D1Database, me: string, prefs: string, at: string): Promise<void> {
  await db
    .prepare(
      "INSERT INTO push_settings (account_id, prefs, updated_at) VALUES (?, ?, ?) ON CONFLICT (account_id) DO UPDATE SET prefs = excluded.prefs, updated_at = excluded.updated_at",
    )
    .bind(me, prefs, at)
    .run();
}

export interface LatestNotice {
  kind: PushKind;
  actor: string;
  url: string;
  extra: string;
}

/** The newest notice of each kind, one row per person and kind. */
export async function saveLatest(
  db: D1Database,
  people: string[],
  notice: LatestNotice,
  at: string,
): Promise<void> {
  await db.batch(
    people.map((id) =>
      db
        .prepare(
          `INSERT INTO push_latest (account_id, kind, actor, url, extra, created_at) VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT (account_id, kind) DO UPDATE SET actor = excluded.actor, url = excluded.url, extra = excluded.extra, created_at = excluded.created_at`,
        )
        .bind(id, notice.kind, notice.actor, notice.url, notice.extra, at),
    ),
  );
}

/** Takes the push slot of a person and kind if nothing was pushed since `since`. True = taken. */
export async function claimPushSlot(
  db: D1Database,
  me: string,
  kind: PushKind,
  at: string,
  since: string,
): Promise<boolean> {
  const claimed = await db
    .prepare(
      "UPDATE push_latest SET pushed_at = ? WHERE account_id = ? AND kind = ? AND (pushed_at IS NULL OR pushed_at <= ?)",
    )
    .bind(at, me, kind, since)
    .run();
  return claimed.meta.changes > 0;
}

export async function newestNotice(
  db: D1Database,
  me: string,
): Promise<(LatestNotice & { created_at: string }) | null> {
  return db
    .prepare(
      "SELECT kind, actor, url, extra, created_at FROM push_latest WHERE account_id = ? ORDER BY created_at DESC LIMIT 1",
    )
    .bind(me)
    .first<LatestNotice & { created_at: string }>();
}

// ---------------------------------------------------------------- phone app push tokens (ADR 0080)

export interface PushDeviceRow {
  deviceId: string;
  accountId: string;
  sessionId: string;
  platform: string;
  token: string;
}

/**
 * One row per phone. Saving again for the same account (new token or sign-in) replaces it; a row
 * of another account is never moved (returns false). The same token on another phone id of this
 * account (the app was installed again) leaves only the new row.
 */
export async function savePushDevice(db: D1Database, row: PushDeviceRow, at: string): Promise<boolean> {
  await db.batch([
    db
      .prepare(
        `INSERT INTO push_devices (device_id, account_id, session_id, platform, token, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (device_id) DO UPDATE SET session_id = excluded.session_id,
           platform = excluded.platform, token = excluded.token, updated_at = excluded.updated_at
         WHERE push_devices.account_id = excluded.account_id`,
      )
      .bind(row.deviceId, row.accountId, row.sessionId, row.platform, row.token, at),
    db
      .prepare(
        `DELETE FROM push_devices WHERE token = ?1 AND account_id = ?2 AND device_id <> ?3
           AND EXISTS (SELECT 1 FROM push_devices WHERE device_id = ?3 AND account_id = ?2 AND token = ?1)`,
      )
      .bind(row.token, row.accountId, row.deviceId),
  ]);
  // Whose the phone is now: another account's means nothing was written.
  const owner = await db
    .prepare("SELECT account_id FROM push_devices WHERE device_id = ?")
    .bind(row.deviceId)
    .first<{ account_id: string }>();
  return owner?.account_id === row.accountId;
}

/** The sign-ins phones were saved with, a page at a time (to find the ones that ended). */
export async function pushDeviceSessions(db: D1Database, after: string, limit: number): Promise<string[]> {
  const { results } = await db
    .prepare("SELECT DISTINCT session_id FROM push_devices WHERE session_id > ? ORDER BY session_id LIMIT ?")
    .bind(after, limit)
    .all<{ session_id: string }>();
  return results.map((r) => r.session_id);
}

/** Forgets the phones of sign-ins that ended (a long list goes as one JSON value). */
export async function deletePushDevicesOfSessions(db: D1Database, sessionIds: string[]): Promise<void> {
  if (sessionIds.length === 0) return;
  await db
    .prepare("DELETE FROM push_devices WHERE session_id IN (SELECT value FROM json_each(?))")
    .bind(JSON.stringify(sessionIds))
    .run();
}

export async function hasPushDevice(db: D1Database, me: string, deviceId: string): Promise<boolean> {
  const row = await db
    .prepare("SELECT 1 AS found FROM push_devices WHERE device_id = ? AND account_id = ?")
    .bind(deviceId, me)
    .first<{ found: number }>();
  return row !== null;
}

export async function deletePushDevice(db: D1Database, me: string, deviceId: string): Promise<void> {
  await db
    .prepare("DELETE FROM push_devices WHERE device_id = ? AND account_id = ?")
    .bind(deviceId, me)
    .run();
}

export async function deletePushDevicesOfSession(db: D1Database, sessionId: string): Promise<void> {
  await db.prepare("DELETE FROM push_devices WHERE session_id = ?").bind(sessionId).run();
}

export async function deletePhonesOfAccount(db: D1Database, me: string): Promise<void> {
  await db.prepare("DELETE FROM push_devices WHERE account_id = ?").bind(me).run();
}

/** Phone app tokens and browser subscriptions both. */
export async function deletePushDevicesOfAccount(db: D1Database, me: string): Promise<void> {
  await db.batch([
    db.prepare("DELETE FROM push_devices WHERE account_id = ?").bind(me),
    db.prepare("DELETE FROM push_subscriptions WHERE account_id = ?").bind(me),
  ]);
}

/** The phones to push to (used once sending through Firebase is turned on). */
export async function pushDeviceTokens(
  db: D1Database,
  me: string,
): Promise<{ platform: string; token: string }[]> {
  const { results } = await db
    .prepare("SELECT platform, token FROM push_devices WHERE account_id = ?")
    .bind(me)
    .all<{ platform: string; token: string }>();
  return results;
}
