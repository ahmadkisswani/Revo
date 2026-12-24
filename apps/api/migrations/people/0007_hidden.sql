-- Hidden while an account waits to be deleted (ADR 0043): its profile isn't shown, searched,
-- followed or messaged. Cleared if the person signs in again. One new column.
ALTER TABLE profiles ADD COLUMN hidden_at TEXT;
