import type { CheckEnv } from "./check";
import { openAiReview, reviewSummary } from "./openai";
import {
  answerAppealRows,
  appealCauseRows,
  decisionsByStrikes,
  openAppealRows,
  type AppealRow,
  type DecisionInsert,
  type DecisionRow,
} from "./repository";
import { decideAppeal, judgeText, WINDOW_DAYS, type CauseCheck } from "./rules";

/**
 * The AI answers appeals (ADR 0067), against a suspension or one decision (a strike or warning).
 * It checks the content that caused it again with the same rules as for reports, and reads the
 * person's own text. It accepts clear mistakes at once: the mistaken strikes and the suspension or
 * warning go, and the API brings back what it can (listings and groups). A person (the super
 * admin) must look when the AI can't check again, and before any rejection of a 30-day suspension
 * or a ban; those stay open for them. Everything else is rejected, with the reason written down.
 */

const DAY_MS = 86_400_000;
/** Strikes checked again per appeal (each is one model call). */
const MAX_STRIKES_CHECKED = 5;
/** An appeal that bullies, threatens or hates, or uses Revo's bad words, is abusive. */
const ABUSIVE = new Set(["harassment", "threat", "hate", "words"]);

export interface AppealAnswer {
  accountId: string;
  answer: "accept" | "reject" | "human";
  /** Things the API should bring back. */
  restore: { kind: string; targetId: string; parentId: string | null }[];
}

/** The text a strike kept, without its label; null when it can't be read again (a photo, spam). */
function strikeText(excerpt: string): string | null {
  if (excerpt.startsWith("[photo") || excerpt.startsWith("[reported spam]")) return null;
  return excerpt.replace(/^\[(reported profile|reported|voice)\]\s*/, "").trim() || null;
}

interface Check {
  id: string;
  check: CauseCheck;
  flags: string[];
  scores: Record<string, number>;
}

/** Checks one strike again: still a problem, fine now, or can't tell. Undefined: the model is down. */
async function recheck(
  env: CheckEnv,
  strike: { id: string; excerpt: string },
  decision: DecisionRow | undefined,
): Promise<Check | undefined> {
  const text = strikeText(strike.excerpt);
  if (text === null) return { id: strike.id, check: "unknown", flags: [], scores: {} };
  const result = await openAiReview(env, text.slice(0, 2000));
  if (!result) return undefined;
  const judged = judgeText(text, result, decision ? [decision.reason] : []);
  // Self-harm instructions never give a strike, so they never count against the person.
  const problem = (judged.problem !== null && judged.problem.strike !== "none") || judged.scam;
  return { id: strike.id, check: problem ? "confirmed" : "mistaken", ...reviewSummary(result) };
}

async function isAbusive(env: CheckEnv, text: string): Promise<boolean | undefined> {
  const result = await openAiReview(env, text);
  if (!result) return undefined;
  const problem = judgeText(text, result, []).problem;
  return problem !== null && ABUSIVE.has(problem.category);
}

/**
 * Answers open appeals, oldest first (only this account's, when given). Stops between appeals
 * at the deadline; an appeal waits when the model can't answer.
 */
export async function answerAppeals(
  env: CheckEnv,
  limit: number,
  deadline?: number,
  accountId?: string,
): Promise<AppealAnswer[]> {
  const answers: AppealAnswer[] = [];
  for (const appeal of await openAppealRows(env, limit, accountId)) {
    if (deadline !== undefined && Date.now() >= deadline) break;
    try {
      const answer = await answerOne(env, appeal);
      if (answer) answers.push(answer);
    } catch (error) {
      console.error(JSON.stringify({ level: "error", message: "AI appeal failed", error: String(error) }));
    }
  }
  return answers;
}

async function answerOne(env: CheckEnv, appeal: AppealRow): Promise<AppealAnswer | null> {
  const abusive = await isAbusive(env, appeal.text);
  if (abusive === undefined) return null;
  const cause = await appealCauseRows(env, appeal.account_id, WINDOW_DAYS * DAY_MS, appeal.decision_id);
  const strikes = cause.strikes.slice(0, MAX_STRIKES_CHECKED);
  const decisions = await decisionsByStrikes(
    env,
    strikes.map((s) => s.id),
  );
  const byStrike = new Map(decisions.map((d) => [d.strike_id, d]));

  const checks: Check[] = [];
  for (const strike of strikes) {
    const result = await recheck(env, strike, byStrike.get(strike.id));
    if (!result) return null;
    checks.push(result);
  }
  const trigger = checks[0];
  const until = cause.suspension?.until ?? null;
  const severe =
    cause.suspension !== null &&
    (until!.startsWith("9999") ||
      Date.parse(until!) - Date.parse(cause.suspension.created_at) >= 30 * DAY_MS);
  const nothing = cause.suspension === null && cause.warningId === null && strikes.length === 0;
  const answer = nothing
    ? { answer: "reject" as const, rule: "A0-nothing", why: "There is nothing running to lift." }
    : decideAppeal({ appealAbusive: abusive, cause: trigger?.check ?? "unknown", severe });

  const accepted = answer.answer === "accept";
  const mistaken = accepted ? checks.filter((c) => c.check === "mistaken").map((c) => c.id) : [];
  const reversed = mistaken
    .map((id) => byStrike.get(id))
    .filter((d): d is DecisionRow => d !== undefined && d.undone !== 1);
  const restore = reversed
    .filter((d) => d.content === "removed")
    .map((d) => ({ kind: d.kind, targetId: d.target_id, parentId: d.parent_id }));
  const actionIds = accepted
    ? [cause.suspension?.id, cause.warningId, ...reversed.map((d) => d.action_id)].filter(
        (id): id is string => typeof id === "string",
      )
    : [];
  const triggerDecision = byStrike.get(trigger?.id ?? "");
  const base = {
    kind: "person",
    targetId: appeal.id,
    parentId: null,
    ownerId: appeal.account_id,
    reason: "appeal",
    reporters: 0,
    reportedAt: appeal.created_at,
    by: "ai",
  };
  const written = await answerAppealRows(
    env,
    appeal.id,
    answer.answer,
    { strikeIds: mistaken, actionIds },
    {
      ...base,
      source: "appeal",
      category: triggerDecision?.category ?? strikes[0]?.category ?? null,
      outcome: accepted ? "accepted" : answer.answer === "human" ? "referred" : "rejected",
      content: restore.length > 0 ? "restored" : null,
      account: accepted ? "lifted" : "none",
      until,
      rule: answer.rule,
      why: answer.why,
      flags: trigger?.flags ?? [],
      scores: trigger?.scores ?? {},
      // An accepted appeal reverses the report decision that caused it.
      undoes: accepted ? (triggerDecision?.id ?? null) : null,
    },
    // Every other report decision it reversed gets its own row, so none keeps an Undo button.
    reversed
      .filter((d) => d.id !== triggerDecision?.id)
      .map((d): DecisionInsert => ({
        ...base,
        source: "appeal",
        kind: d.kind,
        targetId: d.target_id,
        parentId: d.parent_id,
        category: d.category,
        outcome: "undone",
        content: d.content === "removed" ? "restored" : null,
        account: "lifted",
        until: null,
        rule: "A2-mistake",
        why: "Reversed with an accepted appeal.",
        flags: [],
        scores: {},
        undoes: d.id,
      })),
  );
  return written ? { accountId: appeal.account_id, answer: answer.answer, restore } : null;
}
