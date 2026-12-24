/**
 * How big a database file is (the admin dashboard, ADR 0047). D1 reports the size with every
 * answer, so this asks `SELECT 1` and reads no table: infrastructure, like the outbox relay, that
 * runs on every module's database (ADR 0057).
 */
export const databaseBytes = async (db: D1Database) =>
  Number((await db.prepare("SELECT 1").run()).meta.size_after ?? 0);
