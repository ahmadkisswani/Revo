import type { Env } from "../../env";

/**
 * "Download my data" (ADR 0042): everything Revo keeps about one person, as one JSON file, only to
 * that person. Secrets never leave: password hashes, session token hashes, passkey keys and
 * challenges are dropped by name, whatever table they are in.
 */
const SECRET = /hash|secret|public_key|challenge|token/i;

type Row = Record<string, unknown>;
const clean = (rows: Row[]) =>
  rows.map((row) => Object.fromEntries(Object.entries(row).filter(([key]) => !SECRET.test(key))));

async function all(db: D1Database, sql: string, ...params: unknown[]): Promise<Row[]> {
  const { results } = await db
    .prepare(sql)
    .bind(...params)
    .all<Row>();
  return clean(results);
}

export async function exportMyData(env: Env, me: string) {
  const [
    account,
    signInMethods,
    passkeys,
    sessions,
    profile,
    aboutYou,
    following,
    followers,
    blocked,
    cars,
    posts,
    comments,
    likes,
    listings,
    marketMessages,
    chatMessages,
    groupsOwned,
    groupMemberships,
    activeDays,
  ] = await Promise.all([
    all(
      env.AUTH_DB,
      "SELECT id, email, username, display_name, email_verified, created_at FROM accounts WHERE id = ?",
      me,
    ),
    all(env.AUTH_DB, "SELECT provider, email, created_at FROM identities WHERE account_id = ?", me),
    all(env.AUTH_DB, "SELECT * FROM passkeys WHERE account_id = ?", me),
    all(
      env.AUTH_DB,
      "SELECT created_at, last_seen_at, expires_at, revoked_at, user_agent FROM sessions WHERE account_id = ?",
      me,
    ),
    all(env.PEOPLE_DB, "SELECT * FROM profiles WHERE id = ?", me),
    all(env.PEOPLE_DB, "SELECT * FROM private_details WHERE account_id = ?", me),
    all(env.PEOPLE_DB, "SELECT followee_id, created_at FROM follows WHERE follower_id = ?", me),
    all(env.PEOPLE_DB, "SELECT follower_id, created_at FROM follows WHERE followee_id = ?", me),
    all(env.PEOPLE_DB, "SELECT blocked_id, created_at FROM blocks WHERE blocker_id = ?", me),
    all(env.GARAGE_DB, "SELECT * FROM cars WHERE owner_id = ?", me),
    all(env.POSTS_DB, "SELECT * FROM posts WHERE author_id = ? AND deleted_at IS NULL", me),
    all(env.POSTS_DB, "SELECT * FROM comments WHERE author_id = ?", me),
    all(env.POSTS_DB, "SELECT post_id, created_at FROM likes WHERE account_id = ?", me),
    all(env.MARKET_DB, "SELECT * FROM listings WHERE seller_id = ?", me),
    all(env.MARKET_DB, "SELECT conversation_id, body, created_at FROM messages WHERE sender_id = ?", me),
    all(env.CHATS_DB, "SELECT chat_id, body, created_at FROM chat_messages WHERE sender_id = ?", me),
    all(env.GROUPS_DB, "SELECT * FROM groups WHERE owner_id = ?", me),
    all(env.GROUPS_DB, "SELECT * FROM group_members WHERE account_id = ?", me),
    all(env.ANALYTICS_DB, "SELECT day, country, platform, app FROM active_days WHERE account_id = ?", me),
  ]);
  return {
    about:
      "Everything Revo keeps about you, made on request. Messages you received and other people's posts aren't included: they belong to them.",
    exportedAt: new Date().toISOString(),
    account: account[0] ?? null,
    signInMethods,
    passkeys,
    sessions,
    profile: profile[0] ?? null,
    aboutYou: aboutYou[0] ?? null,
    following,
    followers,
    blocked,
    cars,
    posts,
    comments,
    likes,
    listings,
    marketMessages,
    chatMessages,
    groupsOwned,
    groupMemberships,
    activeDays,
  };
}
