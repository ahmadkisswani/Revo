import type { CheckEnv } from "./check";
import { openAiReview, reviewSummary } from "./openai";
import {
  applyReportRows,
  BANNED_UNTIL,
  historyRow,
  lastActedHash,
  openTargets,
  reportCaseRow,
  reporterIdsFor,
} from "./repository";
import { decideReport, judgeText, WINDOW_DAYS, type ReportDecision } from "./rules";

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
  textHash: string;
  /** The strike weighs as a serious one. */
  serious: boolean;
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

const since = () => new Date(Date.now() - WINDOW_DAYS * DAY_MS).toISOString();

/**
 * Reported things waiting for a decision, most reported first, with everyone whose account age
 * matters (the reporters of this thing and of the owner's other spam reports).
 */
export async function reportsToDecide(env: CheckEnv, limit: number) {
  const rows = await openTargets(env, limit);
  return Promise.all(
    rows.map(async (r) => ({
      kind: r.kind,
      targetId: r.target_id,
      ownerId: r.owner_id,
      reporterIds: await reporterIdsFor(env, r.kind, r.target_id, r.owner_id, since()),
    })),
  );
}

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Decides one reported thing; writes nothing. `untrusted`: reporters whose accounts are new (they
 * don't count). Null when there is nothing open any more, or the model can't answer now.
 */
export async function planReport(
  env: CheckEnv,
  kind: string,
  targetId: string,
  owner: OwnerFacts,
  untrusted: string[] = [],
): Promise<ReportPlan | null> {
  const row = await reportCaseRow(env, kind, targetId, untrusted);
  if (!row) return null;
  // Photos and voice were checked when sent; media-only things have no text to read.
  const text = row.snippet.trim() === "[media]" ? "" : row.snippet.trim();
  const reasons = row.reasons.split(",");
  // The model is always asked, also when the word list matched (a swear word can hide a threat).
  const result = text ? await openAiReview(env, text.slice(0, 2000)) : null;
  if (result === undefined) return null;
  const [history, textHash, actedHash] = await Promise.all([
    historyRow(env, row.owner_id, since(), { kind, targetId }, untrusted),
    sha256(text),
    lastActedHash(env, kind, targetId),
  ]);
  const judged = judgeText(text, result, reasons);
  const decision = decideReport(
    {
      kind,
      reasons,
      reporters: row.reporters,
      createdAt: row.target_created_at,
      sameAsBefore: actedHash === textHash,
      ...judged,
    },
    {
      now: Date.now(),
      strikes30: history.strikes30,
      warned30: history.warned30,
      suspensions: history.suspensions,
      lastSuspensionEnd: history.last_until,
      runningSuspensionStart: history.running_start,
      spamItems30: history.spam_items,
      spamReporters30: history.spam_reporters,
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
    textHash,
    serious: judged.problem?.strike === "serious",
    ...reviewSummary(result),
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
        ? new Date(Date.now() + (plan.days ?? 3) * DAY_MS).toISOString()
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
      textHash: plan.textHash,
      strike: acted ? { excerpt: `${prefix} ${plan.snippet}`, serious: plan.serious } : null,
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
