# 0012 — Live updates with Durable Objects

Status: accepted, December 2026

## Decision

- **One `LiveHub` Durable Object per person** holds that person's open app windows as WebSockets
  (hibernation API, so idle connections cost nothing while they wait).
- **`GET /api/v1/live`** opens the connection. It needs the session cookie and Revo's own Origin,
  so another website cannot open it in someone's name.
- **Signals, not data:** the server only sends `{ type: "alert" }` or
  `{ type: "message", conversationId }`. The app then reloads that data through the normal API,
  with the normal ownership checks. Nothing private travels over the live connection.
- **Who signals:** the alerts module after it saves an alert; the market after a chat message (to
  the other person). Signalling is best effort and never fails the action that caused it.
- **The app** keeps one connection open while it is open, pings every 25 seconds, reconnects with a
  growing wait, and reconnects at once when the phone wakes up. The regular checks stay as a
  safety net but run less often (20–60 seconds instead of 5–30).

## Consequences

- New chat messages and alerts appear at once.
- Fewer regular checks means fewer Worker requests and database reads.
- Durable Objects are part of the Workers Paid plan Revo is on.
