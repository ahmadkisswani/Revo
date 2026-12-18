-- Easy sign-in: passkeys and Google (through Firebase Authentication). See ADR 0007.

-- 1 once an outside provider (Google) has confirmed this person owns the email.
ALTER TABLE accounts ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 0;

CREATE TABLE passkeys (
  -- The credential id from the authenticator, base64url.
  id            TEXT PRIMARY KEY,
  account_id    TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  public_key    TEXT NOT NULL,
  counter       INTEGER NOT NULL DEFAULT 0,
  transports    TEXT,
  device_name   TEXT NOT NULL,
  backed_up     INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL,
  last_used_at  TEXT
);
CREATE INDEX idx_passkeys_account ON passkeys (account_id);

-- One challenge per ceremony, used once and only for 5 minutes.
CREATE TABLE passkey_challenges (
  id          TEXT PRIMARY KEY,
  challenge   TEXT NOT NULL,
  purpose     TEXT NOT NULL CHECK (purpose IN ('register', 'sign-in')),
  account_id  TEXT,
  expires_at  TEXT NOT NULL
);
CREATE INDEX idx_passkey_challenges_expiry ON passkey_challenges (expires_at);

-- Sign-in providers linked to an account (today: Google). One account per provider subject.
CREATE TABLE identities (
  provider    TEXT NOT NULL,
  subject     TEXT NOT NULL,
  account_id  TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE,
  email       TEXT,
  created_at  TEXT NOT NULL,
  PRIMARY KEY (provider, subject)
);
CREATE INDEX idx_identities_account ON identities (account_id);
