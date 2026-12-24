import type { AlertKind } from "@revo/contracts";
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
  },
): Promise<GroupedRow[]> {
  const { results } = await db
    .prepare(
      `WITH a AS (
         SELECT ${COLUMNS}, NULL AS group_id, NULL AS group_name
           FROM alerts WHERE recipient_id = ?1 AND created_at <= ?2
         UNION ALL
         SELECT id, kind, actor_id, actor_name, NULL, NULL, created_at, read_at, group_id, group_name
           FROM group_alerts WHERE recipient_id = ?1 AND created_at <= ?2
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
    )
    .all<GroupedRow>();
  return results;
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
