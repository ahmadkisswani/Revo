import { notify } from "./push";
import type { Alert, AlertKind, AlertPage } from "@revo/contracts";
import type { Env } from "./index";
import type { CommentAdded, PersonFollowed, PostLiked } from "@revo/contracts/events";
import { decodeCursor, encodeCursor, newId, nowIso } from "@revo/server-kit";

interface AlertRow {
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

const PAGE = 30;
const COLUMNS = "id, kind, actor_id, actor_name, post_id, snippet, created_at, read_at";

const toAlert = (row: AlertRow): Alert => ({
  id: row.id,
  kind: row.kind,
  actor: { id: row.actor_id, name: row.actor_name },
  postId: row.post_id,
  snippet: row.snippet,
  group: row.group_id ? { id: row.group_id, name: row.group_name ?? "" } : null,
  createdAt: row.created_at,
  read: row.read_at !== null,
});

/**
 * Turns an event into an alert, exactly once: the event marker and the alert are written in one
 * batch, and the dedupe key keeps one alert per like or follow however often a button is tapped.
 */
export async function applyAlertEvent(
  env: Env,
  event: PostLiked | CommentAdded | PersonFollowed,
): Promise<string[]> {
  type NewAlert = {
    recipient: string;
    kind: AlertKind;
    actorId: string;
    actorName: string;
    postId: string | null;
    snippet: string | null;
    dedupe: string;
  };
  const alerts: NewAlert[] = [];
  switch (event.type) {
    case "post.liked":
      alerts.push({
        recipient: event.data.postAuthorId,
        kind: "like",
        actorId: event.data.likerId,
        actorName: event.data.likerName,
        postId: event.data.postId,
        snippet: null,
        dedupe: `like:${event.data.postId}:${event.data.likerId}`,
      });
      break;
    case "comment.added": {
      const d = event.data;
      const base = {
        actorId: d.commenterId,
        actorName: d.commenterName,
        postId: d.postId,
        snippet: d.snippet,
      };
      // Each person gets one alert for a comment: mention, else reply, else comment on their post.
      const told = new Set<string>([d.commenterId]);
      for (const id of d.mentionIds ?? []) {
        if (told.has(id)) continue;
        told.add(id);
        alerts.push({ ...base, recipient: id, kind: "mention", dedupe: `mention:${d.commentId}` });
      }
      if (d.parentAuthorId && !told.has(d.parentAuthorId)) {
        told.add(d.parentAuthorId);
        alerts.push({
          ...base,
          recipient: d.parentAuthorId,
          kind: "reply",
          dedupe: `comment:${d.commentId}`,
        });
      }
      if (!told.has(d.postAuthorId)) {
        alerts.push({
          ...base,
          recipient: d.postAuthorId,
          kind: "comment",
          dedupe: `comment:${d.commentId}`,
        });
      }
      break;
    }
    case "person.followed":
      // Unfollows make no alert; follows from before names were sent show "Someone".
      if (event.data.following) {
        alerts.push({
          recipient: event.data.followeeId,
          kind: "follow",
          actorId: event.data.followerId,
          actorName: event.data.followerName ?? "Someone",
          postId: null,
          snippet: null,
          dedupe: `follow:${event.data.followerId}`,
        });
      }
      break;
  }
  const db = env.ALERTS_DB;
  const written = await db.batch([
    db
      .prepare("INSERT INTO processed_events (event_id, processed_at) VALUES (?, ?) ON CONFLICT DO NOTHING")
      .bind(event.id, nowIso()),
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
          event.occurredAt,
        ),
    ),
  ]);
  // A phone notification only for alerts that are really new (not a like after an unlike).
  const fresh = alerts.filter((_, i) => (written[i + 1]?.meta.changes ?? 0) > 0);
  await Promise.allSettled(
    fresh.map((alert) =>
      notify(env, [alert.recipient], {
        kind: alert.kind,
        actor: alert.actorName,
        url: alert.postId ? `/posts/${alert.postId}` : `/people/${alert.actorId}`,
      }),
    ),
  );
  return alerts.map((alert) => alert.recipient);
}

export async function listAlerts(env: Env, me: string, cursor?: string): Promise<AlertPage> {
  const after = decodeCursor(cursor);
  // Both tables, newest first; each side reads only its own index (recipient, time).
  const page = after ? "AND (created_at < ?2 OR (created_at = ?2 AND id < ?3))" : "";
  const { results } = await env.ALERTS_DB.prepare(
    `SELECT * FROM (
       SELECT ${COLUMNS}, NULL AS group_id, NULL AS group_name FROM alerts WHERE recipient_id = ?1 ${page}
       UNION ALL
       SELECT id, kind, actor_id, actor_name, NULL, NULL, created_at, read_at, group_id, group_name
         FROM group_alerts WHERE recipient_id = ?1 ${page}
     ) ORDER BY created_at DESC, id DESC LIMIT ?4`,
  )
    .bind(me, after?.createdAt ?? "", after?.id ?? "", PAGE + 1)
    .all<AlertRow>();
  const rows = results.slice(0, PAGE);
  const last = rows.at(-1);
  return {
    items: rows.map(toAlert),
    nextCursor:
      results.length > PAGE && last ? encodeCursor({ created_at: last.created_at, id: last.id }) : null,
  };
}

export async function unreadCount(env: Env, me: string): Promise<number> {
  const row = await env.ALERTS_DB.prepare(
    `SELECT (SELECT COUNT(*) FROM alerts WHERE recipient_id = ?1 AND read_at IS NULL)
          + (SELECT COUNT(*) FROM group_alerts WHERE recipient_id = ?1 AND read_at IS NULL) AS n`,
  )
    .bind(me)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

export async function markAllRead(env: Env, me: string): Promise<void> {
  const db = env.ALERTS_DB;
  const now = nowIso();
  await db.batch([
    db.prepare("UPDATE alerts SET read_at = ? WHERE recipient_id = ? AND read_at IS NULL").bind(now, me),
    db
      .prepare("UPDATE group_alerts SET read_at = ? WHERE recipient_id = ? AND read_at IS NULL")
      .bind(now, me),
  ]);
}

/**
 * A group invite or join request (ADR 0035): saved once per group, person and kind, then the
 * phone is told (if they want group notifications). Returns who got a new alert.
 */
export async function addGroupAlert(
  env: Env,
  recipients: string[],
  alert: {
    kind: "group_invite" | "group_request";
    actorId: string;
    actorName: string;
    groupId: string;
    groupName: string;
  },
): Promise<string[]> {
  const db = env.ALERTS_DB;
  const people = [...new Set(recipients)].filter((id) => id !== alert.actorId);
  if (people.length === 0) return [];
  const now = nowIso();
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
          alert.actorName.slice(0, 80),
          alert.groupId,
          alert.groupName.slice(0, 80),
          `${alert.kind}:${alert.groupId}:${alert.actorId}`,
          now,
        ),
    ),
  );
  const fresh = people.filter((_, i) => (written[i]?.meta.changes ?? 0) > 0);
  await notify(env, fresh, {
    kind: alert.kind,
    actor: alert.actorName,
    url: `/groups/${alert.groupId}`,
    extra: alert.groupName,
  });
  return fresh;
}
