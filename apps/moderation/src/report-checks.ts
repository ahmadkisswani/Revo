import type { CheckEnv } from "./check";
import { openAiReview } from "./openai";
import { applyReportRows, BANNED_UNTIL, historyRow, openTargets, reportCaseRow } from "./repository";
import { decideReport, RULE_WINDOW_DAYS, type ReportDecision } from "./rules";
import { hasBadWords } from "./words";

/**
 * The AI decides every report (ADR 0067; it replaces the admin queue of ADR 0031/0046).
 * For each reported thing: the model reads it, rules.ts decides from what it found and the
 * owner's history, the API takes the content down if needed, then applyReport writes the
 * strike, the warning or suspension and the decision together. Nothing is written before the
 * API confirms, so a failure anywhere just means the thing is decided again on the next run.
 */

const DAY_MS = 86_400_000;
/** The reason that names the decision, most serious first. */
const REASON_ORDER = ["hate", "harassment", "sexual", "violence", "scam", "spam", "other"];

export interface ReportPlan extends ReportDecision {
  kind: string;
  targetId: string;
  parentId: string | null;
  ownerId: string;
  reason: string;
  snippet: string;
  flags: string[];
  scores: Record<string, number>;
  reporters: number;
  reportedAt: string;
}

/** What the API knows about an owner and the moderation database doesn't. */
export interface OwnerFacts {
  ageDays: number | null;
  protected: boolean;
}

/** Reported things waiting for a decision, most reported first. */
export async function reportsToDecide(env: CheckEnv, limit: number) {
  const rows = await openTargets(env, limit);
  return rows.map((r) => ({ kind: r.kind, targetId: r.target_id, ownerId: r.owner_id }));
}

/**
 * Decides one reported thing; writes nothing. Null when there is nothing open any more, or the
 * model can't answer now (it waits for the next run).
 */
export async function planReport(
  env: CheckEnv,
  kind: string,
  targetId: string,
  owner: OwnerFacts,
): Promise<ReportPlan | null> {
  const row = await reportCaseRow(env, kind, targetId);
  if (!row) return null;
  const text = row.snippet.trim();
  let flags: string[] = [];
  let scores: Record<string, number> = {};
  let badWords = false;
  // Photos and voice were checked when sent; media-only things have no text to read.
  if (text && text !== "[media]") {
    badWords = hasBadWords(text);
    if (!badWords) {
      const review = await openAiReview(env, text.slice(0, 2000));
      if (!review) return null;
      ({ flags, scores } = review);
    }
  }
  const now = Date.now();
  const history = await historyRow(
    env,
    row.owner_id,
    new Date(now - RULE_WINDOW_DAYS * DAY_MS).toISOString(),
  );
  const reasons = row.reasons.split(",");
  const decision = decideReport(
    { kind, reasons, reporters: row.reporters, flags, scores, badWords },
    {
      now,
      strikes30: history.strikes30,
      suspensions: history.suspensions,
      lastSuspensionEnd: history.last_until,
      spamItems30: history.spam_items,
      accountAgeDays: owner.ageDays,
      protected: owner.protected,
    },
  );
  return {
    ...decision,
    kind,
    targetId,
    parentId: row.parent_id,
    ownerId: row.owner_id,
    reason: REASON_ORDER.find((r) => reasons.includes(r)) ?? reasons[0] ?? "other",
    snippet: text,
    flags: badWords ? ["words"] : flags,
    scores,
    reporters: row.reporters,
    reportedAt: row.first_at,
  };
}

/**
 * Writes a decision after the API did its part (took the content down, when the plan says so).
 * Safe to run twice: the second time finds no open reports and writes nothing.
 */
export async function applyReport(env: CheckEnv, plan: ReportPlan): Promise<{ applied: boolean }> {
  const until =
    plan.account === "ban"
      ? BANNED_UNTIL
      : plan.account === "suspension"
        ? new Date(Date.now() + (plan.days ?? 7) * DAY_MS).toISOString()
        : null;
  const prefix =
    plan.kind === "person"
      ? "[reported profile]"
      : plan.category === "spam" || plan.category === "scam"
        ? "[reported spam]"
        : "[reported]";
  const acted = plan.account !== "none";
  const applied = await applyReportRows(
    env,
    {
      source: "report",
      kind: plan.kind,
      targetId: plan.targetId,
      parentId: plan.parentId,
      ownerId: plan.ownerId,
      reason: plan.reason,
      category: plan.category,
      outcome: plan.outcome,
      content: plan.content === "remove" ? "removed" : "kept",
      account: plan.account,
      until,
      rule: plan.rule,
      why: plan.why,
      flags: plan.flags,
      scores: plan.scores,
      reporters: plan.reporters,
      reportedAt: plan.reportedAt,
      by: "ai",
      strike: acted ? { excerpt: `${prefix} ${plan.snippet}` } : null,
      action:
        plan.account === "warning"
          ? "warning"
          : plan.account === "suspension" || plan.account === "ban"
            ? "suspension"
            : null,
    },
    plan.content === "remove" || acted ? "removed" : "dismissed",
  );
  return { applied };
}
