-- Phone app push tokens (ADR 0080). New table only. One row per phone (X-Revo-Device-Id), tied
-- to the sign-in it was saved with, so it is deleted when that sign-in ends.
CREATE TABLE push_devices (
  device_id   TEXT PRIMARY KEY,
  account_id  TEXT NOT NULL,
  session_id  TEXT NOT NULL,
  platform    TEXT NOT NULL,
  token       TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
CREATE INDEX idx_push_devices_account ON push_devices (account_id);
CREATE INDEX idx_push_devices_session ON push_devices (session_id);
CREATE INDEX idx_push_devices_token ON push_devices (token);
