import type { AiDecision, MyStanding, ReportInput } from "@revo/contracts";
import type { CheckEnv } from "./check";
import { nextStep, WINDOW_DAYS } from "./rules";
import { startOfToday } from "./time";
import { suspendedUntil } from "./standing";
import {
  BANNED_UNTIL,
  closeReportRows,
  decideAppealRow,
  decisionRow,
  insertAppeal,
  insertDecision,
  insertReport,
  insertSuspension,
  latestAppealOf,
  latestDecisions,
  decidedSince,
  applyUndoRows,
  openAppealOf,
  ownerOfReported,
  decisionsOf,
  humanAppealRows,
  standingRow,
  waitingCounts,
  type DecisionInsert,
  type DecisionRow,
} from "./repository";

type Env = CheckEnv;

/** Saves a report. One per person per thing: reporting twice changes nothing. */
export async function addReport(
  env: Env,
  input: Omit<ReportInput, "parentId"> & {
    reporterId: string;
    ownerId: string;
    snippet: string;
    parentId: string | null;
    /** When the reported thing was made (the API looked it up); null when unknown. */
    targetCreatedAt?: string | null;
  },
) {
  await insertReport(env, {
    reporterId: input.reporterId,
    kind: input.kind,
    targetId: input.targetId,
    parentId: input.parentId ?? null,
    ownerId: input.ownerId,
    reason: input.reason,
    note: (input.note ?? "").slice(0, 500),
    snippet: (input.snippet ?? "").slice(0, 300),
    targetCreatedAt: input.targetCreatedAt ?? null,
  });
}

// ---------------------------------------------------------------- the super admin's emergency actions

const emergency = (input: {
  kind: string;
  targetId: string;
  parentId?: string | null;
  ownerId: string;
  outcome: string;
  content?: "removed" | "kept" | null;
  account?: string | null;
  until?: string | null;
  rule: string;
  why: string;
  by: string;
}): DecisionInsert => ({
  source: "admin",
  parentId: null,
  reason: "admin",
  category: null,
  content: null,
  account: null,
  until: null,
  flags: [],
  scores: {},
  reporters: 0,
  reportedAt: null,
  ...input,
});

/** Closes every open report about one thing, and writes it in the log. */
export async function closeReports(
  env: Env,
  kind: string,
  targetId: string,
  status: "dismissed" | "removed",
  by: string,
) {
  const ownerId = await ownerOfReported(env, kind, targetId);
  await closeReportRows(env, kind, targetId, status, by);
  await insertDecision(
    env,
    emergency({
      kind,
      targetId,
      ownerId,
      outcome: status === "removed" ? "removed" : "no_action",
      content: status === "removed" ? "removed" : "kept",
      rule: "E1-manual",
      why: status === "removed" ? "The super admin took it down." : "The super admin closed the reports.",
      by,
    }),
  );
}

/** Suspends someone for some days (or for good with days = 0). */
export async function suspend(env: Env, accountId: string, days: number, by = "admin") {
  const until = days > 0 ? new Date(Date.now() + days * 86_400_000).toISOString() : BANNED_UNTIL;
  const actionId = await insertSuspension(env, accountId, until);
  await insertDecision(env, {
    ...emergency({
      kind: "person",
      targetId: accountId,
      ownerId: accountId,
      outcome: days > 0 ? "suspended" : "banned",
      account: days > 0 ? "suspension" : "ban",
      until,
      rule: "E2-manual",
      why: "The super admin suspended the account.",
      by,
    }),
    actionId,
  });
}

/**
 * The super admin answers an open appeal (those the AI handed over, ADR 0067). Accepted: the
 * suspension ends, and an appeal about one decision also removes its strike and warning.
 * Whose it was and what to bring back, or null when there is no open appeal with this id.
 */
export async function decideAppeal(env: Env, id: string, accept: boolean, by: string) {
  const row = await decideAppealRow(env, id, accept, by);
  if (!row) return null;
  let restore: Restore | null = null;
  if (accept && row.decisionId) {
    const undone = await undoDecision(env, row.decisionId, by, true);
    restore = undone.result === "done" ? undone.restore : null;
  }
  await insertDecision(
    env,
    emergency({
      kind: "person",
      targetId: id,
      ownerId: row.accountId,
      outcome: accept ? "accepted" : "rejected",
      account: accept ? "lifted" : "none",
      rule: "E3-manual",
      why: "The super admin answered the appeal.",
      by,
    }),
  );
  return { accountId: row.accountId, restore };
}

// ---------------------------------------------------------------- appeals

/** After a rejected appeal, the next one can come this much later (each costs model calls). */
const APPEAL_COOLDOWN_MS = 24 * 3_600_000;
const WINDOW_MS = WINDOW_DAYS * 86_400_000;

/** A decision the person may still appeal: from a report, it acted on the account, not reversed, recent. */
const appealable = (r: DecisionRow, now: number) =>
  r.source === "report" &&
  (r.strike_id !== null || r.action_id !== null) &&
  r.undone !== 1 &&
  now - Date.parse(r.decided_at) < WINDOW_MS;

/**
 * Someone asks for a review: of their running suspension, or of one decision (a strike or a
 * warning). One open appeal at a time, and a day's wait after a rejection.
 */
export async function addAppeal(
  env: Env,
  accountId: string,
  text: string,
  decisionId: string | null = null,
): Promise<"ok" | "open" | "wait" | "notSuspended" | "notAppealable"> {
  if (await openAppealOf(env, accountId)) return "open";
  const last = await latestAppealOf(env, accountId);
  if (
    last?.status === "rejected" &&
    Date.now() - Date.parse(last.decided_at ?? last.created_at) < APPEAL_COOLDOWN_MS
  )
    return "wait";
  if (decisionId) {
    const row = await decisionRow(env, decisionId);
    if (!row || row.owner_id !== accountId || !appealable(row, Date.now())) return "notAppealable";
  } else if (!(await suspendedUntil(env, accountId))) return "notSuspended";
  await insertAppeal(env, accountId, text.slice(0, 1000), decisionId);
  return "ok";
}

export async function myAppeal(env: Env, accountId: string) {
  const row = await latestAppealOf(env, accountId);
  return row ? { status: row.status, createdAt: row.created_at } : null;
}

/** The person's own text a strike kept, without its label, cut short; null for photos. */
function ownText(excerpt: string | null): string | null {
  if (!excerpt || excerpt.startsWith("[photo")) return null;
  const text = excerpt.replace(/^\[(reported profile|reported spam|reported|voice)\]\s*/, "").trim();
  if (!text) return null;
  return text.length > 120 ? `${text.slice(0, 120)}…` : text;
}

/**
 * A person's own standing (ADR 0067): what was decided about their content and account, the
 * rule, and what one more strike would do. Never who reported them.
 */
export async function standing(env: Env, accountId: string): Promise<MyStanding> {
  const now = Date.now();
  const [rows, counts, open] = await Promise.all([
    decisionsOf(env, accountId, 50),
    standingRow(env, accountId, new Date(now - WINDOW_MS).toISOString()),
    openAppealOf(env, accountId),
  ]);
  const next = nextStep({
    serious: false,
    strikes30: counts.strikes30 + 1,
    warned30: counts.warned30,
    suspensions: counts.suspensions,
  }).action;
  return {
    decisions: rows.map((r) => ({
      id: r.id,
      source: r.source as MyStanding["decisions"][number]["source"],
      kind: r.kind as MyStanding["decisions"][number]["kind"],
      outcome: r.outcome as MyStanding["decisions"][number]["outcome"],
      rule: r.rule,
      category: r.category,
      decidedAt: r.decided_at,
      until: r.until,
      undone: r.undone === 1,
      canAppeal: !open && appealable(r, now),
      excerpt: ownText(r.excerpt),
    })),
    strikes30: counts.strikes30,
    suspendedUntil: counts.suspendedUntil,
    next,
    appealOpen: open !== null,
  };
}

// ---------------------------------------------------------------- the decision log (ADR 0067)

const parse = <T>(text: string, empty: T): T => {
  try {
    return JSON.parse(text) as T;
  } catch {
    return empty;
  }
};

function toDecision(r: DecisionRow): AiDecision {
  return {
    id: r.id,
    source: r.source as AiDecision["source"],
    kind: r.kind as AiDecision["kind"],
    targetId: r.target_id,
    parentId: r.parent_id,
    ownerId: r.owner_id,
    reason: r.reason,
    category: r.category,
    outcome: r.outcome as AiDecision["outcome"],
    content: r.content as AiDecision["content"],
    account: r.account as AiDecision["account"],
    until: r.until,
    rule: r.rule,
    why: r.why,
    flags: parse<string[]>(r.flags, []),
    scores: parse<Record<string, number>>(r.scores, {}),
    reporters: r.reporters,
    decidedAt: r.decided_at,
    by: r.by,
    undone: r.undone === 1,
    canUndo: r.undone !== 1 && undoable(r),
  };
}

/** A decision did something that can be reversed. */
const undoable = (r: DecisionRow) =>
  (r.source === "report" || r.source === "admin") &&
  (r.strike_id !== null || r.action_id !== null || r.content === "removed");

/** The newest decisions and what still waits; "today" is the viewer's own day (their time zone). */
export async function decisionLog(env: Env, limit = 100, timeZone?: string) {
  const startOfDay = startOfToday(Date.now(), timeZone);
  const [rows, waiting, today] = await Promise.all([
    latestDecisions(env, limit),
    waitingCounts(env),
    decidedSince(env, startOfDay),
  ]);
  return {
    decisions: rows.map((r) => ({ ...toDecision(r), excerpt: ownText(r.excerpt) })),
    waiting: { ...waiting, total: waiting.reports + waiting.appeals },
    today: { decided: today.decided, removed: today.removed },
    lastAiAt: today.lastAiAt,
  };
}

type Restore = { kind: string; targetId: string; parentId: string | null };

/**
 * Can this decision be reversed, and what would come back? Writes nothing: the API brings the
 * content back first, then calls undoDecision, so a failed restore can simply be tried again.
 */
export async function undoCheck(
  env: Env,
  id: string,
): Promise<{ result: "ok" | "missing" | "nothing"; restore: Restore | null }> {
  const row = await decisionRow(env, id);
  if (!row) return { result: "missing", restore: null };
  if (row.undone === 1 || !undoable(row)) return { result: "nothing", restore: null };
  return {
    result: "ok",
    restore:
      row.content === "removed" ? { kind: row.kind, targetId: row.target_id, parentId: row.parent_id } : null,
  };
}

/**
 * Reverses one decision (the super admin's emergency undo, or an accepted appeal about it): its
 * strike and its warning or suspension go, and the undo is written once. `restored`: the API
 * brought the content back. "missing": no such decision; "nothing": nothing to reverse, or done.
 */
export async function undoDecision(
  env: Env,
  id: string,
  by: string,
  restored: boolean,
): Promise<{ result: "done" | "missing" | "nothing"; restore: Restore | null }> {
  const row = await decisionRow(env, id);
  if (!row) return { result: "missing", restore: null };
  if (row.undone === 1 || !undoable(row)) return { result: "nothing", restore: null };
  const done = await applyUndoRows(env, row, {
    source: "undo",
    kind: row.kind,
    targetId: row.target_id,
    parentId: row.parent_id,
    ownerId: row.owner_id,
    reason: row.reason,
    category: row.category,
    outcome: "undone",
    content: row.content === "removed" && restored ? "restored" : null,
    account: row.strike_id || row.action_id ? "lifted" : "none",
    until: null,
    rule: "U1-undo",
    why: `The super admin reversed ${row.rule}. Later decisions that counted its strike are not changed.`,
    flags: [],
    scores: {},
    reporters: row.reporters,
    reportedAt: null,
    by,
  });
  if (!done) return { result: "nothing", restore: null };
  return {
    result: "done",
    restore:
      row.content === "removed" ? { kind: row.kind, targetId: row.target_id, parentId: row.parent_id } : null,
  };
}

/** Appeals a person must answer (the super admin), for the Emergency section. */
export async function humanAppeals(env: Env) {
  const rows = await humanAppealRows(env, 50);
  return rows.map((r) => ({
    id: r.id,
    accountId: r.account_id,
    text: r.text,
    createdAt: r.created_at,
    rule: r.ai_rule ?? "E2-manual",
  }));
}
