import type { ModerationAction, ModerationCategory, ModerationPlace } from "@revo/contracts";
import { DAY_MS, newId, nowIso } from "@revo/server-kit";

/**
 * The rules, like other big apps:
 * - Bad words: each block is a strike. 3 strikes in 30 days → a warning. Another strike
 *   within 30 days of the warning → a suspension.
 * - Bullying and insults ("harassment", ADR 0066) count like bad words: a normal strike.
 * - Hate, sexual content, child abuse, violence, threats and self-harm instructions: a
 *   suspension at once.
 * - Suspensions grow: 3 days, then 30 days, then a ban.
 */
const WINDOW_MS = 30 * DAY_MS;
const STRIKES_FOR_WARNING = 3;
const SUSPENSIONS_MS = [3 * DAY_MS, 30 * DAY_MS];
export const BANNED_UNTIL = "9999-12-31T00:00:00.000Z";
const SEVERE = new Set<ModerationCategory>(["hate", "sexual", "child", "violence", "threat", "self-harm"]);

/**
 * strikes.category only allows the first five kinds (a CHECK the table can't drop without a
 * rebuild), so newer kinds are kept in `detail` and the old column gets the closest old kind
 * with the same weight: bullying is a normal strike like bad words; threats and self-harm
 * instructions are serious like violence. The real kind is COALESCE(detail, category).
 */
const STORED_AS: Partial<Record<ModerationCategory, ModerationCategory>> = {
  harassment: "words",
  threat: "violence",
  "self-harm": "violence",
};

export interface Env {
  MODERATION_DB: D1Database;
}

export async function recordStrike(
  env: Env,
  accountId: string,
  category: ModerationCategory,
  excerpt: string,
  place?: ModerationPlace | null,
): Promise<{ action: ModerationAction; until: string | null }> {
  const now = Date.now();
  const since = new Date(now - WINDOW_MS).toISOString();
  const [, recent, warning, suspensions] = await env.MODERATION_DB.batch([
    env.MODERATION_DB.prepare(
      `INSERT INTO strikes (id, account_id, category, detail, place, excerpt, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      newId(),
      accountId,
      STORED_AS[category] ?? category,
      STORED_AS[category] ? category : null,
      place ?? null,
      excerpt.slice(0, 280),
      nowIso(),
    ),
    env.MODERATION_DB.prepare(
      "SELECT COUNT(*) AS n FROM strikes WHERE account_id = ? AND created_at > ?",
    ).bind(accountId, since),
    env.MODERATION_DB.prepare(
      "SELECT 1 AS n FROM actions WHERE account_id = ? AND kind = 'warning' AND created_at > ? LIMIT 1",
    ).bind(accountId, since),
    env.MODERATION_DB.prepare(
      "SELECT COUNT(*) AS n FROM actions WHERE account_id = ? AND kind = 'suspension'",
    ).bind(accountId),
  ]);
  const strikes = (recent!.results[0] as { n: number }).n;
  const warned = warning!.results.length > 0;
  const suspendedBefore = (suspensions!.results[0] as { n: number }).n;

  let action: ModerationAction = "blocked";
  if (SEVERE.has(category) || (warned && strikes > STRIKES_FOR_WARNING)) action = "suspended";
  else if (!warned && strikes >= STRIKES_FOR_WARNING) action = "warning";

  let until: string | null = null;
  if (action === "suspended") {
    const length = SUSPENSIONS_MS[suspendedBefore];
    until = length === undefined ? BANNED_UNTIL : new Date(now + length).toISOString();
  }
  if (action !== "blocked") {
    await env.MODERATION_DB.prepare(
      "INSERT INTO actions (id, account_id, kind, until, created_at) VALUES (?, ?, ?, ?, ?)",
    )
      .bind(newId(), accountId, action === "warning" ? "warning" : "suspension", until, nowIso())
      .run();
  }
  return { action, until };
}

/** The end of the account's current suspension, or null when it can post. */
export async function suspendedUntil(env: Env, accountId: string): Promise<string | null> {
  const row = await env.MODERATION_DB.prepare(
    "SELECT MAX(until) AS until FROM actions WHERE account_id = ? AND kind = 'suspension' AND until > ?",
  )
    .bind(accountId, nowIso())
    .first<{ until: string | null }>();
  return row?.until ?? null;
}
