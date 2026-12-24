import { notify } from "./push";
import type {
  Alert,
  AlertGroup,
  AlertKind,
  AlertPage,
  AlertSection,
  AlertSectionKey,
  AlertSectionPage,
} from "@revo/contracts";
import { isTimeZone } from "@revo/contracts";
import type { Env } from "./index";
import type { CommentAdded, PersonFollowed, PostLiked } from "@revo/contracts/events";
import { decodeCursor, encodeCursor, nowIso } from "@revo/server-kit";
import * as repo from "./repository";
import type { AlertRow, GroupedRow, NewAlert } from "./repository";

const PAGE = 30;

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
  const isNew = await repo.insertEventAlerts(env.ALERTS_DB, event.id, event.occurredAt, alerts);
  // A phone notification only for alerts that are really new (not a like after an unlike).
  const fresh = alerts.filter((_, i) => isNew[i]);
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
  const results = await repo.alertsPage(env.ALERTS_DB, me, decodeCursor(cursor), PAGE + 1);
  const rows = results.slice(0, PAGE);
  const last = rows.at(-1);
  return {
    items: rows.map(toAlert),
    nextCursor:
      results.length > PAGE && last ? encodeCursor({ created_at: last.created_at, id: last.id }) : null,
  };
}

export function unreadCount(env: Env, me: string): Promise<number> {
  return repo.countUnread(env.ALERTS_DB, me);
}

export function markAllRead(env: Env, me: string): Promise<void> {
  return repo.markRead(env.ALERTS_DB, me, nowIso());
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
  const people = [...new Set(recipients)].filter((id) => id !== alert.actorId);
  if (people.length === 0) return [];
  const isNew = await repo.insertGroupAlerts(
    env.ALERTS_DB,
    people,
    {
      ...alert,
      actorName: alert.actorName.slice(0, 80),
      groupName: alert.groupName.slice(0, 80),
      dedupe: `${alert.kind}:${alert.groupId}:${alert.actorId}`,
    },
    nowIso(),
  );
  const fresh = people.filter((_, i) => isNew[i]);
  await notify(env, fresh, {
    kind: alert.kind,
    actor: alert.actorName,
    url: `/groups/${alert.groupId}`,
    extra: alert.groupName,
  });
  return fresh;
}

// ---------------------------------------------------------------- sections and groups (ADR 0055)

/** Section order on screen. "new" = not read when the list was opened. */
const SECTIONS: AlertSectionKey[] = ["new", "today", "week", "earlier"];
/** Likes on the same post fold into one row; all follows fold into one row. */
const FOLD_BY_POST: AlertKind[] = ["like"];
const FOLD_ALL: AlertKind[] = ["follow"];
/** A row holds at most this many alerts; older ones start a new row. */
const GROUP_MAX = 50;
/** People sent with each row (the app shows two faces and two names). */
const ACTORS = 3;
/** "This week" = the 6 days before today. */
const WEEK_DAYS = 6;
/**
 * The sections show a person's newest 1,000 alerts at most (ADR 0058), so a page costs the same for
 * someone with 10 alerts and someone with a million. Older ones are not shown in the app; the last
 * page says they exist (`moreHistory`).
 */
export const SECTIONS_LOOK_BACK = 1000;

/** The UTC offset of a zone at an instant, in ms (local = utc + offset). */
function offsetAt(ms: number, timeZone: string): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    })
      .formatToParts(new Date(ms))
      .map((p) => [p.type, Number(p.value)]),
  ) as Record<string, number>;
  const local = Date.UTC(
    parts.year!,
    parts.month! - 1,
    parts.day!,
    parts.hour!,
    parts.minute!,
    parts.second!,
  );
  return local - Math.floor(ms / 1000) * 1000;
}

/** The instant a local day starts in a zone, `daysBack` days before the day of `ms`. */
export function startOfDay(ms: number, timeZone: string, daysBack = 0): number {
  const local = new Date(ms + offsetAt(ms, timeZone));
  const midnight = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - daysBack);
  // Two steps, so a change of summer time between the two moments is taken into account.
  let start = midnight - offsetAt(midnight, timeZone);
  start = midnight - offsetAt(start, timeZone);
  return start;
}

interface SectionCursor {
  v: 1;
  /** The moment the first page was read: later pages use the same days and the same "new". */
  asOf: string;
  tz: string;
  section: number;
  latestAt: string;
  key: string;
}

function encodeSectionCursor(cursor: SectionCursor): string {
  return btoa(JSON.stringify(cursor));
}

function decodeSectionCursor(cursor: string | undefined): SectionCursor | null {
  if (!cursor) return null;
  try {
    const c = JSON.parse(atob(cursor)) as Partial<SectionCursor>;
    if (
      c.v === 1 &&
      typeof c.asOf === "string" &&
      !Number.isNaN(Date.parse(c.asOf)) &&
      isTimeZone(c.tz) &&
      Number.isInteger(c.section) &&
      typeof c.latestAt === "string" &&
      typeof c.key === "string"
    )
      return c as SectionCursor;
  } catch {
    // Not one of ours: start from the top.
  }
  return null;
}

function toGroup(me: string, rows: GroupedRow[]): AlertGroup {
  const first = rows[0]!;
  const actors = [...new Map(rows.map((r) => [r.actor_id, { id: r.actor_id, name: r.actor_name }])).values()];
  const count = first.people;
  const group = first.group_id ? { id: first.group_id, name: first.group_name ?? "" } : null;
  const target: AlertGroup["target"] = group
    ? { type: "group", id: group.id }
    : first.post_id
      ? { type: "post", id: first.post_id }
      : rows.length > 1 || count > 1
        ? { type: "followers", id: me }
        : { type: "person", id: first.actor_id };
  return {
    key: first.gkey,
    kind: first.kind,
    actors: actors.slice(0, ACTORS),
    count,
    postId: first.post_id,
    group,
    snippet: count === 1 && rows.length === 1 ? first.snippet : null,
    latestAt: first.latest_at,
    unread: first.section === 0,
    target,
  };
}

/**
 * The Alerts list as the app shows it: sections ("new", then today / this week / earlier in the
 * person's own time zone), each with rows where likes on one post, and follows, are folded.
 */
export async function listAlertSections(
  env: Env,
  me: string,
  options: { timeZone: string; cursor?: string; now?: Date; pageSize?: number },
): Promise<AlertSectionPage> {
  const after = decodeSectionCursor(options.cursor);
  const timeZone = after?.tz ?? (isTimeZone(options.timeZone) ? options.timeZone : "UTC");
  const asOf = after?.asOf ?? (options.now ?? new Date()).toISOString();
  const pageSize = options.pageSize ?? PAGE;
  const asOfMs = Date.parse(asOf);
  const rows = await repo.groupedPage(env.ALERTS_DB, me, {
    asOf,
    todayFrom: new Date(startOfDay(asOfMs, timeZone)).toISOString(),
    weekFrom: new Date(startOfDay(asOfMs, timeZone, WEEK_DAYS)).toISOString(),
    foldByPost: FOLD_BY_POST,
    foldAll: FOLD_ALL,
    groupMax: GROUP_MAX,
    after: after && { section: after.section, latestAt: after.latestAt, key: after.key },
    limit: pageSize + 1,
    members: ACTORS,
    lookBack: SECTIONS_LOOK_BACK,
  });

  // Rows come ordered by group; cut them into groups, then into sections.
  const groups: GroupedRow[][] = [];
  for (const row of rows) {
    const last = groups.at(-1);
    if (last && last[0]!.section === row.section && last[0]!.gkey === row.gkey) last.push(row);
    else groups.push([row]);
  }
  const shown = groups.slice(0, pageSize);
  const sections: AlertSection[] = [];
  for (const members of shown) {
    const key = SECTIONS[members[0]!.section] ?? "earlier";
    const group = toGroup(me, members);
    const last = sections.at(-1);
    if (last?.key === key) last.groups.push(group);
    else sections.push({ key, groups: [group] });
  }
  const end = groups.length > pageSize ? shown.at(-1)?.[0] : undefined;
  // The badge counts every unread alert, also one outside the window (it came late with an old
  // time, ADR 0061). Saying so lets the app mark it read, so the badge does not stay stuck.
  const [unread, beyond] = await Promise.all([
    repo.countUnread(env.ALERTS_DB, me),
    end ? false : repo.hasAlertsBeyond(env.ALERTS_DB, me, asOf, SECTIONS_LOOK_BACK),
  ]);
  return {
    sections,
    nextCursor: end
      ? encodeSectionCursor({
          v: 1,
          asOf,
          tz: timeZone,
          section: end.section,
          latestAt: end.latest_at,
          key: end.gkey,
        })
      : null,
    timeZone,
    hasUnread: unread > 0,
    moreHistory: beyond,
  };
}
