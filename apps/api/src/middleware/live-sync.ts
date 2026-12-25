import { TAB_HEADER, type SyncArea } from "@revo/contracts";
import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "../env";
import { signal, tabOf } from "../modules/live/hub";

/**
 * Which parts of the app's saved data a change touches, by the API path it was made on. Only
 * paths of things a person changes about their own account; sign-in, push, reports and admin
 * change nothing the app keeps (ADR 0069).
 */
export function syncAreas(path: string): SyncArea[] {
  const [, module, ...rest] = path.replace(/^\/api\/v1/, "").split("/");
  const tail = rest.join("/");
  switch (module) {
    case "posts":
      return ["posts"];
    case "people":
      if (/^me\/(avatar|google-photo)/.test(tail)) return ["people", "avatar"];
      if (/\/(block|follow)$/.test(tail)) return ["people", "posts"];
      return ["people"];
    case "garage":
      return ["garage"];
    case "market":
      return ["market", "chats"];
    case "groups":
      return ["groups", "posts"];
    case "chats":
      return ["chats"];
    case "alerts":
      return ["alerts"];
    case "foryou":
      return ["foryou"];
    default:
      return [];
  }
}

const WRITES = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * After a change that worked, your other open windows and devices are told which parts to
 * refresh (the window that made it already knows, so it is skipped). Best effort, after the
 * answer: it never slows down or breaks the change.
 */
export const liveSync: MiddlewareHandler<AppEnv> = async (c, next) => {
  await next();
  if (!WRITES.has(c.req.method) || c.res.status >= 300) return;
  const caller = c.get("caller");
  if (!caller) return;
  const areas = syncAreas(c.req.path);
  if (!areas.length) return;
  const tab = tabOf(c.req.header(TAB_HEADER));
  c.executionCtx.waitUntil(signal(c.env, caller.accountId, { type: "sync", areas }, tab));
};
