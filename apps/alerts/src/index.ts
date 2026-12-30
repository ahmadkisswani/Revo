import type { AlertPage, AlertSectionPage } from "@revo/contracts";
import type { CommentAdded, PersonFollowed, PostLiked } from "@revo/contracts/events";
import { WorkerEntrypoint } from "cloudflare:workers";
import type { PushPrefs } from "@revo/contracts";
import * as push from "./push";
import {
  addGroupAlert,
  applyAlertEvent,
  listAlertSections,
  listAlerts,
  markAllRead,
  unreadCount,
} from "./service";

export interface Env extends push.PushEnv {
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

  /** The list in sections and folded rows (ADR 0055). `timeZone` is the app's; unknown = UTC. */
  sections(me: string, timeZone: string, cursor?: string): Promise<AlertSectionPage> {
    return listAlertSections(this.env, me, { timeZone, cursor });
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

  // ---- Phone notifications (ADR 0032)
  pushKey(): string | null {
    return push.pushKey(this.env);
  }
  subscribe(me: string, endpoint: string): Promise<boolean> {
    return push.subscribe(this.env, me, endpoint);
  }
  unsubscribe(me: string, endpoint: string): Promise<void> {
    return push.unsubscribe(this.env, me, endpoint);
  }
  pushPrefs(me: string): Promise<PushPrefs> {
    return push.getPrefs(this.env, me);
  }
  savePushPrefs(me: string, prefs: PushPrefs): Promise<void> {
    return push.savePrefs(this.env, me, prefs);
  }
  notify(ids: string[], notice: push.Notice): Promise<void> {
    return push.notify(this.env, ids, notice);
  }
  latestPush(me: string) {
    return push.latest(this.env, me);
  }

  /** A group invite or join request (ADR 0035). Returns who got a new alert. */
  groupAlert(recipients: string[], alert: Parameters<typeof addGroupAlert>[2]): Promise<string[]> {
    return addGroupAlert(this.env, recipients, alert);
  }

  // ---- Phone app push tokens (ADR 0080)
  saveDevice(me: string, device: push.DeviceToken): Promise<boolean> {
    return push.saveDevice(this.env, me, device);
  }
  deviceSessions(after: string, limit: number): Promise<string[]> {
    return push.deviceSessions(this.env, after, limit);
  }
  forgetSessions(sessionIds: string[]): Promise<void> {
    return push.forgetSessions(this.env, sessionIds);
  }
  deviceOn(me: string, deviceId: string): Promise<boolean> {
    return push.deviceOn(this.env, me, deviceId);
  }
  removeDevice(me: string, deviceId: string): Promise<void> {
    return push.removeDevice(this.env, me, deviceId);
  }
  forgetSession(sessionId: string): Promise<void> {
    return push.forgetSession(this.env, sessionId);
  }
  forgetPhones(me: string): Promise<void> {
    return push.forgetPhones(this.env, me);
  }
  forgetAccount(me: string): Promise<void> {
    return push.forgetAccount(this.env, me);
  }
}
