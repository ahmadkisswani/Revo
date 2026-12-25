import type { ModerationAction, ModerationCategory, ModerationPlace } from "@revo/contracts";
import { DAY_MS, newId, nowIso } from "@revo/server-kit";
import { nextStep, WINDOW_DAYS } from "./rules";

/**
 * The rules, like other big apps:
 * - Bad words: each block is a strike. 3 strikes in 30 days → a warning. Another strike
 *   within 30 days of the warning → a suspension.
 * - Bullying and insults ("harassment", ADR 0066) count like bad words: a normal strike.
 * - Threats: a normal strike, unless the AI is sure (ADR 0066): then like hate.
 * - Hate, sexual content, child abuse, violence: a suspension at once.
 * - Self-harm instructions: blocked with no strike at all (the writer may be at risk), so they
 *   never reach this.
 * - Suspensions grow: 3 days, then 30 days, then a ban.
 */
const WINDOW_MS = WINDOW_DAYS * DAY_MS;
export const BANNED_UNTIL = "9999-12-31T00:00:00.000Z";
/** Serious when the caller doesn't say: report removals (ADR 0046) and older callers. */
const SEVERE = new Set<ModerationCategory>(["hate", "sexual", "child", "violence", "threat"]);

/**
 * strikes.category only allows the first five kinds (a CHECK the table can't drop without a
 * rebuild), so newer kinds are kept in `detail` and the old column gets the old kind with the
 * same weight: "words" for a normal strike, "violence" for a serious one. The real kind is
 * COALESCE(detail, category); anything reading strikes must use that.
 */
const NEWER_KINDS = new Set<ModerationCategory>(["harassment", "threat", "self-harm"]);

export interface Env {
  MODERATION_DB: D1Database;
}

export async function recordStrike(
  env: Env,
  accountId: string,
  category: ModerationCategory,
  excerpt: string,
  place?: ModerationPlace | null,
  /** How much the strike weighs; by default from the category (SEVERE). */
  weight?: "normal" | "serious",
): Promise<{ action: ModerationAction; until: string | null }> {
  const serious = weight ? weight === "serious" : SEVERE.has(category);
  const newer = NEWER_KINDS.has(category);
  const now = Date.now();
  const since = new Date(now - WINDOW_MS).toISOString();
  const [, recent, warning, suspensions] = await env.MODERATION_DB.batch([
    env.MODERATION_DB.prepare(
      `INSERT INTO strikes (id, account_id, category, detail, place, excerpt, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      newId(),
      accountId,
      newer ? (serious ? "violence" : "words") : category,
      newer ? category : null,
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

  // The same ladder as report decisions (rules.ts, ADR 0067).
  const step = nextStep({ serious, strikes30: strikes, warned30: warned, suspensions: suspendedBefore });
  const action: ModerationAction =
    step.action === "strike" ? "blocked" : step.action === "warning" ? "warning" : "suspended";
  const until =
    step.action === "ban"
      ? BANNED_UNTIL
      : step.action === "suspension"
        ? new Date(now + step.days * DAY_MS).toISOString()
        : null;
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
