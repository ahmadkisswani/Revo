-- Admin dashboard (ADR 0025). Daily activity, one row per person per day: country from
-- Cloudflare, platform from the app. Health counters per hour (requests are sampled 1 in 100).
CREATE TABLE active_days (
  day         TEXT NOT NULL,          -- YYYY-MM-DD (UTC)
  account_id  TEXT NOT NULL,
  country     TEXT NOT NULL,          -- ISO code, "XX" if unknown
  platform    TEXT NOT NULL,          -- ios | android | windows | mac | linux | other
  app         TEXT NOT NULL,          -- web | phone-app
  PRIMARY KEY (day, account_id)
);
CREATE INDEX idx_active_days_account ON active_days (account_id, day);

CREATE TABLE api_hourly (
  hour        TEXT PRIMARY KEY,       -- YYYY-MM-DDTHH (UTC)
  requests    INTEGER NOT NULL DEFAULT 0,  -- estimated (sampled × 100)
  errors      INTEGER NOT NULL DEFAULT 0,  -- every 5xx answer
  total_ms    INTEGER NOT NULL DEFAULT 0,  -- of the sampled requests
  sampled     INTEGER NOT NULL DEFAULT 0
);
