import type { CheckEnv } from "./check";
import { openAiReview } from "./openai";
import {
  answerAppealRows,
  appealCauseRows,
  decisionsByStrikes,
  openAppealRows,
  type DecisionRow,
} from "./repository";
import { decideAppeal, decideReport, RULE_WINDOW_DAYS, type CauseCheck } from "./rules";
import { hasBadWords } from "./words";

/**
 * The AI answers appeals (ADR 0067). It checks the content that caused the suspension again,
 * with the current rules and the reason people gave, and reads the person's own text. It
 * accepts clear mistakes only: the suspension ends, the mistaken strikes go, and the API brings
 * back what it can (listings and groups). Everything else is rejected with the reason written down.
 */

const DAY_MS = 86_400_000;
/** Strikes checked again per appeal (each is one model call). */
const MAX_STRIKES_CHECKED = 5;
/** An appeal that bullies or threatens is rejected. */
const ABUSIVE = ["harassment", "harassment/threatening", "hate", "hate/threatening", "violence"];

export interface AppealAnswer {
  accountId: string;
  accepted: boolean;
  /** Things the API should bring back. */
  restore: { kind: string; targetId: string; parentId: string | null }[];
}

/** The text a strike kept, without its label; null when it can't be read again (a photo, spam). */
function strikeText(excerpt: string): string | null {
  if (excerpt.startsWith("[photo") || excerpt.startsWith("[reported spam]")) return null;
  return excerpt.replace(/^\[(reported profile|reported|voice)\]\s*/, "").trim() || null;
}

const NEUTRAL = {
  strikes30: 0,
  suspensions: 0,
  lastSuspensionEnd: null,
  spamItems30: 0,
  accountAgeDays: null,
  protected: false,
};

/** Checks one strike again: still a problem, fine now, or can't tell. Undefined: the model is down. */
async function recheck(
  env: CheckEnv,
  strike: { category: string; excerpt: string },
  decision: DecisionRow | undefined,
): Promise<{ check: CauseCheck; flags: string[]; scores: Record<string, number> } | undefined> {
  const text = strikeText(strike.excerpt);
  if (text === null) return { check: "unknown", flags: [], scores: {} };
  if (hasBadWords(text)) return { check: "confirmed", flags: ["words"], scores: {} };
  const review = await openAiReview(env, text.slice(0, 2000));
  if (!review) return undefined;
  // Same table as for reports, with what people reported, and no history: is the content itself a problem?
  const found = decideReport(
    {
      kind: decision?.kind ?? "post",
      reasons: decision ? [decision.reason] : [],
      reporters: decision?.reporters ?? 0,
      flags: review.flags,
      scores: review.scores,
      badWords: false,
    },
    { ...NEUTRAL, now: Date.now() },
  );
  // Never-punished rules (care, self-harm instructions) don't count against the person.
  const problem = found.category !== null && found.rule !== "R9-care" && found.rule !== "R10-instructions";
  return { check: problem ? "confirmed" : "mistaken", ...review };
}

async function isAbusive(env: CheckEnv, text: string): Promise<boolean | undefined> {
  if (hasBadWords(text)) return true;
  const review = await openAiReview(env, text);
  if (!review) return undefined;
  return ABUSIVE.some((flag) => review.flags.includes(flag) && (review.scores[flag] ?? 1) >= 0.5);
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

async function answerOne(
  env: CheckEnv,
  appeal: { id: string; account_id: string; text: string; created_at: string },
): Promise<AppealAnswer | null> {
  const abusive = await isAbusive(env, appeal.text);
  if (abusive === undefined) return null;
  const cause = await appealCauseRows(env, appeal.account_id, RULE_WINDOW_DAYS * DAY_MS);
  const strikes = cause.strikes.slice(0, MAX_STRIKES_CHECKED);
  const decisions = await decisionsByStrikes(
    env,
    strikes.map((s) => s.id),
  );
  const byStrike = new Map(decisions.map((d) => [d.strike_id, d]));

  const checks: { id: string; check: CauseCheck; flags: string[]; scores: Record<string, number> }[] = [];
  if (!abusive) {
    for (const strike of strikes) {
      const result = await recheck(env, strike, byStrike.get(strike.id));
      if (!result) return null;
      checks.push({ id: strike.id, ...result });
    }
  }
  const trigger = checks[0];
  const answer = cause.suspension
    ? decideAppeal({ appealAbusive: abusive, cause: trigger?.check ?? "unknown" })
    : { accept: false, rule: "A0-ended", why: "There is no running suspension to lift." };
  const mistaken = answer.accept ? checks.filter((c) => c.check === "mistaken").map((c) => c.id) : [];
  const restore = mistaken
    .map((id) => byStrike.get(id))
    .filter((d): d is DecisionRow => d !== undefined && d.content === "removed")
    .map((d) => ({ kind: d.kind, targetId: d.target_id, parentId: d.parent_id }));

  const written = await answerAppealRows(
    env,
    appeal.id,
    answer.accept,
    { strikeIds: mistaken, suspensionId: cause.suspension?.id ?? null },
    {
      source: "appeal",
      kind: "person",
      targetId: appeal.id,
      parentId: null,
      ownerId: appeal.account_id,
      reason: "appeal",
      category: byStrike.get(trigger?.id ?? "")?.category ?? strikes[0]?.category ?? null,
      outcome: answer.accept ? "accepted" : "rejected",
      content: restore.length > 0 ? "restored" : null,
      account: answer.accept ? "lifted" : "none",
      until: cause.suspension?.until ?? null,
      rule: answer.rule,
      why: answer.why,
      flags: trigger?.flags ?? [],
      scores: trigger?.scores ?? {},
      reporters: 0,
      reportedAt: appeal.created_at,
      by: "ai",
      // An accepted appeal reverses the report decision that caused it (no Undo left to do).
      undoes: answer.accept ? (byStrike.get(trigger?.id ?? "")?.id ?? null) : null,
    },
  );
  return written ? { accountId: appeal.account_id, accepted: answer.accept, restore } : null;
}
