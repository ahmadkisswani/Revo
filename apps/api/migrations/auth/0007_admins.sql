-- Admins added by the super admin (ADR 0048). The super admin is set in ADMIN_IDS, never here.
CREATE TABLE admins (
  account_id  TEXT PRIMARY KEY,
  added_by    TEXT NOT NULL,
  created_at  TEXT NOT NULL
) WITHOUT ROWID;
