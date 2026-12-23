import { DurableObject } from "cloudflare:workers";
import type { Env } from "../../env";

/** What the app is told. It then reloads what changed; nothing private travels in the signal. */
export type LiveSignal =
  | { type: "alert"; postId?: string }
  | { type: "message"; conversationId: string }
  | { type: "chat"; chatId: string };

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
    return new Response(null, { status: 101, webSocket: client });
  }

  /** Sends a signal to every open window of this person. */
  async signal(signal: LiveSignal): Promise<number> {
    const message = JSON.stringify(signal);
    let sent = 0;
    for (const socket of this.ctx.getWebSockets()) {
      try {
        socket.send(message);
        sent++;
      } catch {
        // A closed window; the runtime removes it.
      }
    }
    return sent;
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

/**
 * Tells someone's open app windows that something changed. Best effort: if it fails, the app still
 * finds out at its next regular check, so this never breaks the action that caused it.
 */
export async function signal(env: Env, accountId: string, message: LiveSignal): Promise<void> {
  try {
    await env.LIVE.get(env.LIVE.idFromName(accountId)).signal(message);
  } catch (error) {
    console.error(JSON.stringify({ level: "warn", message: "live signal failed", error: String(error) }));
  }
}
