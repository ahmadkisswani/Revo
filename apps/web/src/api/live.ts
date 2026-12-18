import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

type LiveSignal = { type: "alert" } | { type: "message"; conversationId: string };

/**
 * Keeps one live connection open while the app is open. When the server says something changed,
 * the matching data is reloaded at once. If the connection drops it comes back by itself, waiting
 * a little longer each time; the regular checks still run, so nothing is missed meanwhile.
 */
export function useLiveUpdates() {
  const queryClient = useQueryClient();

  useEffect(() => {
    let socket: WebSocket | null = null;
    let retry = 0;
    let stopped = false;
    let ping: ReturnType<typeof setInterval> | undefined;
    let reconnect: ReturnType<typeof setTimeout> | undefined;

    const onSignal = (signal: LiveSignal) => {
      if (signal.type === "alert") {
        void queryClient.invalidateQueries({ queryKey: ["alerts"] });
      } else {
        void queryClient.invalidateQueries({ queryKey: ["market", "thread", signal.conversationId] });
        void queryClient.invalidateQueries({ queryKey: ["market", "conversations"] });
        void queryClient.invalidateQueries({ queryKey: ["market", "unread"] });
      }
    };

    const open = () => {
      if (stopped) return;
      const url = `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/v1/live`;
      socket = new WebSocket(url);
      socket.onopen = () => {
        retry = 0;
        // Mobile networks drop quiet connections; a small ping keeps it open.
        ping = setInterval(() => socket?.readyState === WebSocket.OPEN && socket.send("ping"), 25_000);
      };
      socket.onmessage = (event) => {
        if (event.data === "pong") return;
        try {
          onSignal(JSON.parse(String(event.data)) as LiveSignal);
        } catch {
          // ignore anything unexpected
        }
      };
      socket.onclose = () => {
        clearInterval(ping);
        if (stopped) return;
        retry++;
        reconnect = setTimeout(open, Math.min(30_000, 1000 * 2 ** retry));
      };
    };

    // Reconnect straight away when the phone wakes up or the tab comes back.
    const onVisible = () => {
      if (document.visibilityState === "visible" && socket?.readyState !== WebSocket.OPEN) {
        clearTimeout(reconnect);
        retry = 0;
        open();
      }
    };

    open();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      clearInterval(ping);
      clearTimeout(reconnect);
      document.removeEventListener("visibilitychange", onVisible);
      socket?.close();
    };
  }, [queryClient]);
}
