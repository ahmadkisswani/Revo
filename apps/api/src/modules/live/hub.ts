import { DurableObject } from "cloudflare:workers";
import type { LiveSignal } from "@revo/contracts";
import type { Env } from "../../env";

/** What the app is told (packages/contracts). It then reloads what changed; nothing private travels. */
export type { LiveSignal };

/** A window's id from the app (`?tab=`), so a change isn't announced back to the window that made it. */
const TAB = /^[0-9a-f]{8,32}$/;
/** Set by the live route (never taken from the app): the socket's sign-in, and when it must close. */
export const LIVE_SESSION_HEADER = "X-Revo-Live-Session";
export const LIVE_UNTIL_HEADER = "X-Revo-Live-Until";

interface Attachment {
  tab: string | null;
  session?: string | null;
  until?: number | null;
}

export const tabOf = (value: string | null | undefined): string | null =>
  value && TAB.test(value) ? value : null;

/**
 * One per person: holds that person's open app windows (WebSockets) and passes signals to them.
 * Uses WebSocket hibernation, so an idle connection costs nothing while it waits.
 */
export class LiveHub extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Answer the app's keep-alive "ping" without waking this object, so an open app costs
    // nothing between real signals (before, every ping every 25 seconds woke it and was billed).
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  override async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade") !== "websocket")
      return new Response("Expected WebSocket", { status: 426 });
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    const until = Date.parse(request.headers.get(LIVE_UNTIL_HEADER) ?? "");
    const attachment: Attachment = {
      tab: tabOf(new URL(request.url).searchParams.get("tab")),
      session: request.headers.get(LIVE_SESSION_HEADER),
      until: Number.isFinite(until) ? until : null,
    };
    server.serializeAttachment(attachment);
    if (attachment.until) await this.wakeAt(attachment.until);
    return new Response(null, { status: 101, webSocket: client });
  }

  /** Sends a signal to every open window of this person, except the one that caused it. */
  async signal(signal: LiveSignal, exceptTab: string | null = null): Promise<number> {
    const message = JSON.stringify(signal);
    let sent = 0;
    for (const socket of this.ctx.getWebSockets()) {
      try {
        if (
          exceptTab &&
          (socket.deserializeAttachment() as { tab?: string | null } | null)?.tab === exceptTab
        )
          continue;
        socket.send(message);
        sent++;
      } catch {
        // A closed window; the runtime removes it.
      }
    }
    return sent;
  }

  /** Closes the sockets of one sign-in (sign-out, a device signed out), or of all (null: password, deletion). */
  async closeSessions(sessionId: string | null): Promise<number> {
    let closed = 0;
    for (const socket of this.ctx.getWebSockets()) {
      const attachment = socket.deserializeAttachment() as Attachment | null;
      if (sessionId !== null && attachment?.session !== sessionId) continue;
      closeSocket(socket, 4401, "signed out");
      closed++;
    }
    return closed;
  }

  /** A phone's access token ran out: close its socket; the app refreshes and opens a new one. */
  override async alarm(): Promise<void> {
    const now = Date.now();
    let next: number | null = null;
    for (const socket of this.ctx.getWebSockets()) {
      const until = (socket.deserializeAttachment() as Attachment | null)?.until;
      if (!until) continue;
      if (until <= now) closeSocket(socket, 4401, "token expired");
      else next = next === null ? until : Math.min(next, until);
    }
    if (next !== null) await this.ctx.storage.setAlarm(next);
  }

  private async wakeAt(time: number) {
    const current = await this.ctx.storage.getAlarm();
    if (current === null || time < current) await this.ctx.storage.setAlarm(time);
  }

  /** Pings are answered by the auto-response above; this only runs if one ever gets through. */
  override async webSocketMessage(socket: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (message === "ping") socket.send("pong");
  }

  override async webSocketClose(socket: WebSocket, code: number): Promise<void> {
    try {
      socket.close(code === 1005 ? 1000 : code, "bye");
    } catch {
      // already closed
    }
  }
}

function closeSocket(socket: WebSocket, code: number, reason: string) {
  try {
    socket.close(code, reason);
  } catch {
    // already closed
  }
}

/**
 * Tells someone's open app windows that something changed. Best effort: if it fails, the app still
 * finds out at its next regular check, so this never breaks the action that caused it.
 */
export async function signal(
  env: Env,
  accountId: string,
  message: LiveSignal,
  exceptTab: string | null = null,
): Promise<void> {
  try {
    await env.LIVE.get(env.LIVE.idFromName(accountId)).signal(message, exceptTab);
  } catch (error) {
    console.error(JSON.stringify({ level: "warn", message: "live signal failed", error: String(error) }));
  }
}
