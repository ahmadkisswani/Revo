import type { AlertPage } from "@revo/contracts";
import type { CommentAdded, PersonFollowed, PostLiked } from "@revo/contracts/events";
import { WorkerEntrypoint } from "cloudflare:workers";
import { applyAlertEvent, listAlerts, markAllRead, unreadCount } from "./service";

export interface Env {
  ALERTS_DB: D1Database;
}

/**
 * The alerts service's whole interface, called over a service binding. The caller has already
 * checked who is asking; `me` is that person's account id.
 */
export default class AlertsService extends WorkerEntrypoint<Env> {
  /** No public address: anything reaching this by HTTP gets a 404. */
  override fetch(): Response {
    return new Response(null, { status: 404 });
  }

  list(me: string, cursor?: string): Promise<AlertPage> {
    return listAlerts(this.env, me, cursor);
  }

  unreadCount(me: string): Promise<number> {
    return unreadCount(this.env, me);
  }

  markAllRead(me: string): Promise<void> {
    return markAllRead(this.env, me);
  }

  /** Turns an event into alerts, once. Returns who got a new alert, so the caller can tell them live. */
  apply(event: PostLiked | CommentAdded | PersonFollowed): Promise<string[]> {
    return applyAlertEvent(this.env, event);
  }
}
