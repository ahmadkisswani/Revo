import type { Alert, AlertKind, AlertPage } from "@revo/contracts";
import type { Env } from "../../env";
import type { CommentAdded, PersonFollowed, PostLiked } from "../../events";
import { newId } from "../../lib/crypto";
import { decodeCursor, encodeCursor } from "../../lib/cursor";
import { nowIso } from "../../lib/time";
import { signal } from "../live/hub";

interface AlertRow {
  id: string;
  kind: AlertKind;
  actor_id: string;
  actor_name: string;
  post_id: string | null;
  snippet: string | null;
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
): Promise<void> {
  let alert: {
    recipient: string;
    kind: AlertKind;
    actorId: string;
    actorName: string;
    postId: string | null;
    snippet: string | null;
    dedupe: string;
  } | null = null;
  switch (event.type) {
    case "post.liked":
      alert = {
        recipient: event.data.postAuthorId,
        kind: "like",
        actorId: event.data.likerId,
        actorName: event.data.likerName,
        postId: event.data.postId,
        snippet: null,
        dedupe: `like:${event.data.postId}:${event.data.likerId}`,
      };
      break;
    case "comment.added":
      alert = {
        recipient: event.data.postAuthorId,
        kind: "comment",
        actorId: event.data.commenterId,
        actorName: event.data.commenterName,
        postId: event.data.postId,
        snippet: event.data.snippet,
        dedupe: `comment:${event.data.commentId}`,
      };
      break;
    case "person.followed":
      // Unfollows make no alert; follows from before names were sent show "Someone".
      if (event.data.following) {
        alert = {
          recipient: event.data.followeeId,
          kind: "follow",
          actorId: event.data.followerId,
          actorName: event.data.followerName ?? "Someone",
          postId: null,
          snippet: null,
          dedupe: `follow:${event.data.followerId}`,
        };
      }
      break;
  }
  const db = env.ALERTS_DB;
  const marker = db
    .prepare("INSERT INTO processed_events (event_id, processed_at) VALUES (?, ?) ON CONFLICT DO NOTHING")
    .bind(event.id, nowIso());
  if (!alert) {
    await marker.run();
    return;
  }
  await db.batch([
    marker,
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
  ]);
  await signal(env, alert.recipient, { type: "alert" });
}

export async function listAlerts(env: Env, me: string, cursor?: string): Promise<AlertPage> {
  const after = decodeCursor(cursor);
  const { results } = await env.ALERTS_DB.prepare(
    `SELECT ${COLUMNS} FROM alerts WHERE recipient_id = ?
       ${after ? "AND (created_at < ? OR (created_at = ? AND id < ?))" : ""}
      ORDER BY created_at DESC, id DESC LIMIT ?`,
  )
    .bind(me, ...(after ? [after.createdAt, after.createdAt, after.id] : []), PAGE + 1)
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
    "SELECT COUNT(*) AS n FROM alerts WHERE recipient_id = ? AND read_at IS NULL",
  )
    .bind(me)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

export async function markAllRead(env: Env, me: string): Promise<void> {
  await env.ALERTS_DB.prepare("UPDATE alerts SET read_at = ? WHERE recipient_id = ? AND read_at IS NULL")
    .bind(nowIso(), me)
    .run();
}
