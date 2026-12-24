import type { AiDecision, ReportInput } from "@revo/contracts";
import type { CheckEnv } from "./check";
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
  applyUndoRows,
  openAppealOf,
  ownerOfReported,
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

/** Accept (the suspension ends now) or reject an appeal. Whose it was, or null. */
export async function decideAppeal(env: Env, id: string, accept: boolean, by: string) {
  const accountId = await decideAppealRow(env, id, accept, by);
  if (accountId)
    await insertDecision(
      env,
      emergency({
        kind: "person",
        targetId: id,
        ownerId: accountId,
        outcome: accept ? "accepted" : "rejected",
        account: accept ? "lifted" : "none",
        rule: "E3-manual",
        why: "The super admin answered the appeal.",
        by,
      }),
    );
  return accountId;
}

// ---------------------------------------------------------------- appeals

/** A suspended person explains why the decision is wrong; one open appeal at a time. */
export async function addAppeal(env: Env, accountId: string, text: string): Promise<"ok" | "open"> {
  if (await openAppealOf(env, accountId)) return "open";
  await insertAppeal(env, accountId, text.slice(0, 1000));
  return "ok";
}

export async function myAppeal(env: Env, accountId: string) {
  const row = await latestAppealOf(env, accountId);
  return row ? { status: row.status, createdAt: row.created_at } : null;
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

/** The newest decisions and what still waits for the AI. */
export async function decisionLog(env: Env, limit = 100) {
  const [rows, waiting] = await Promise.all([latestDecisions(env, limit), waitingCounts(env)]);
  return { decisions: rows.map(toDecision), waiting };
}

/**
 * The super admin reverses one decision (emergency undo): its strike and its warning or
 * suspension go. The answer tells the API what to bring back. "missing": no such decision;
 * "nothing": it did nothing that can be reversed, or it was already undone.
 */
export async function undoDecision(
  env: Env,
  id: string,
  by: string,
): Promise<{
  result: "done" | "missing" | "nothing";
  restore: { kind: string; targetId: string; parentId: string | null } | null;
}> {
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
    content: row.content === "removed" ? "restored" : null,
    account: row.strike_id || row.action_id ? "lifted" : "none",
    until: null,
    rule: "U1-undo",
    why: `The super admin reversed ${row.rule}.`,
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
