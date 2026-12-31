-- Error alerts by email (ADR 0086). Helper data only; the nightly clean-up keeps 14 days.

-- What the server errors (5xx) were, per hour. Logs keep only 1 in 100 lines in production.
CREATE TABLE api_errors (
  hour        TEXT NOT NULL,          -- YYYY-MM-DDTHH (UTC)
  route       TEXT NOT NULL,          -- "GET /api/v1/posts/:id": the pattern, never the real id
  message     TEXT NOT NULL,
  n           INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (hour, route, message)
);

-- Events that failed every retry (the dead-letter queue), kept so they can be sent again.
CREATE TABLE failed_events (
  id          TEXT PRIMARY KEY,       -- the event's id
  type        TEXT NOT NULL,
  payload     TEXT NOT NULL,          -- the whole event, JSON
  failed_at   TEXT NOT NULL
);
CREATE INDEX idx_failed_events_at ON failed_events (failed_at);

-- When each problem was last emailed, so the same one is not sent every 5 minutes.
CREATE TABLE health_notices (
  problem     TEXT PRIMARY KEY,
  sent_at     TEXT NOT NULL
);
