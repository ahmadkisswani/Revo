/**
 * SQL for reports, appeals and the AI's decisions (ADR 0031, 0067). Rules live in rules.ts and
 * the services (reports.ts, report-checks.ts, appeals.ts); this file only reads and writes.
 */
import { newId, nowIso } from "@revo/server-kit";

interface Env {
  MODERATION_DB: D1Database;
}

export const BANNED_UNTIL = "9999-12-31T00:00:00.000Z";

// ---------------------------------------------------------------- reports

export async function insertReport(
  env: Env,
  r: {
    reporterId: string;
    kind: string;
    targetId: string;
    parentId: string | null;
    ownerId: string;
    reason: string;
    note: string;
    snippet: string;
  },
) {
  await env.MODERATION_DB.prepare(
    `INSERT INTO reports (id, reporter_id, kind, target_id, parent_id, owner_id, reason, note, snippet, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (reporter_id, kind, target_id) DO NOTHING`,
  )
    .bind(
      newId(),
      r.reporterId,
      r.kind,
      r.targetId,
      r.parentId,
      r.ownerId,
      r.reason,
      r.note,
      r.snippet,
      nowIso(),
    )
    .run();
}

/** Reported things with open reports, most reported first. */
export async function openTargets(env: Env, limit: number) {
  const { results } = await env.MODERATION_DB.prepare(
    `SELECT kind, target_id, MAX(owner_id) AS owner_id FROM reports WHERE status = 'open'
      GROUP BY kind, target_id ORDER BY COUNT(*) DESC, MIN(created_at) LIMIT ?`,
  )
    .bind(limit)
    .all<{ kind: string; target_id: string; owner_id: string }>();
  return results;
}

export interface ReportCaseRow {
  parent_id: string | null;
  owner_id: string;
  snippet: string;
  reasons: string;
  first_at: string;
  reporters: number;
}

/** One reported thing: its open reports together, and how many different people ever reported it. */
export function reportCaseRow(env: Env, kind: string, targetId: string) {
  return env.MODERATION_DB.prepare(
    `SELECT MAX(parent_id) AS parent_id, MAX(owner_id) AS owner_id, MAX(snippet) AS snippet,
            GROUP_CONCAT(DISTINCT reason) AS reasons, MIN(created_at) AS first_at,
            (SELECT COUNT(DISTINCT reporter_id) FROM reports a WHERE a.kind = ?1 AND a.target_id = ?2) AS reporters
       FROM reports WHERE kind = ?1 AND target_id = ?2 AND status = 'open' HAVING COUNT(*) > 0`,
  )
    .bind(kind, targetId)
    .first<ReportCaseRow>();
}

export interface HistoryRow {
  strikes30: number;
  suspensions: number;
  last_until: string | null;
  spam_items: number;
}

/** What the rules need to know about an account's past. */
export async function historyRow(env: Env, accountId: string, since: string): Promise<HistoryRow> {
  const db = env.MODERATION_DB;
  const [strikes, suspensions, spam] = await db.batch([
    db
      .prepare("SELECT COUNT(*) AS n FROM strikes WHERE account_id = ? AND created_at > ?")
      .bind(accountId, since),
    db
      .prepare(
        "SELECT COUNT(*) AS n, MAX(until) AS last_until FROM actions WHERE account_id = ? AND kind = 'suspension'",
      )
      .bind(accountId),
    db
      .prepare(
        `SELECT COUNT(*) AS n FROM (SELECT 1 FROM reports
          WHERE owner_id = ? AND reason IN ('spam', 'scam') AND created_at > ?
          GROUP BY kind, target_id HAVING COUNT(DISTINCT reporter_id) >= 2)`,
      )
      .bind(accountId, since),
  ]);
  const s = suspensions!.results[0] as { n: number; last_until: string | null };
  return {
    strikes30: (strikes!.results[0] as { n: number }).n,
    suspensions: s.n,
    last_until: s.last_until,
    spam_items: (spam!.results[0] as { n: number }).n,
  };
}

// ---------------------------------------------------------------- decisions

export interface DecisionInsert {
  source: "report" | "appeal" | "admin" | "undo";
  kind: string;
  targetId: string;
  parentId: string | null;
  ownerId: string;
  reason: string;
  category: string | null;
  outcome: string;
  content: "removed" | "kept" | "restored" | null;
  account: string | null;
  until: string | null;
  rule: string;
  why: string;
  flags: string[];
  scores: Record<string, number>;
  reporters: number;
  reportedAt: string | null;
  by: string;
  undoes?: string | null;
  strikeId?: string | null;
  actionId?: string | null;
}

/** The decision row; `where` makes it conditional (… WHERE <where>), with its own values. */
function decisionStatement(env: Env, d: DecisionInsert, where = "1", values: unknown[] = []) {
  return env.MODERATION_DB.prepare(
    `INSERT INTO decisions (id, source, kind, target_id, parent_id, owner_id, reason, category, outcome,
       content, account, until, rule, why, flags, scores, reporters, reported_at, decided_at, by, undoes,
       strike_id, action_id)
     SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${where}`,
  ).bind(
    newId(),
    d.source,
    d.kind,
    d.targetId,
    d.parentId,
    d.ownerId,
    d.reason,
    d.category,
    d.outcome,
    d.content,
    d.account,
    d.until,
    d.rule,
    d.why.slice(0, 300),
    JSON.stringify(d.flags),
    JSON.stringify(d.scores),
    d.reporters,
    d.reportedAt,
    nowIso(),
    d.by,
    d.undoes ?? null,
    d.strikeId ?? null,
    d.actionId ?? null,
    ...values,
  );
}

export async function insertDecision(env: Env, d: DecisionInsert) {
  await decisionStatement(env, d).run();
}

/** The strikes table keeps its first five categories (ADR 0016); the decision keeps the real one. */
function strikeCategory(category: string): string {
  if (["hate", "sexual", "child", "violence"].includes(category)) return category;
  if (category === "threat" || category === "self-harm") return "violence";
  return "words";
}

const OPEN_REPORTS = "EXISTS (SELECT 1 FROM reports WHERE kind = ? AND target_id = ? AND status = 'open')";

/**
 * Writes a report decision in one go: the strike, the warning or suspension, the decision and
 * the closed reports. Only while the reports are still open, so running it twice (a retry, two
 * runs at once) gives one strike, never two. True when it was written now.
 */
export async function applyReportRows(
  env: Env,
  d: DecisionInsert & { strike: { excerpt: string } | null; action: "warning" | "suspension" | null },
  status: "removed" | "dismissed",
): Promise<boolean> {
  const db = env.MODERATION_DB;
  const at = nowIso();
  const strikeId = d.strike ? newId() : null;
  const actionId = d.action ? newId() : null;
  const open = [d.kind, d.targetId];
  const statements: D1PreparedStatement[] = [];
  if (d.strike && d.category)
    statements.push(
      db
        .prepare(
          `INSERT INTO strikes (id, account_id, category, detail, place, excerpt, created_at)
           SELECT ?, ?, ?, ?, ?, ?, ? WHERE ${OPEN_REPORTS}`,
        )
        .bind(
          strikeId,
          d.ownerId,
          strikeCategory(d.category),
          // The real kind when the old column can't hold it (ADR 0066), and where it was.
          strikeCategory(d.category) === d.category ? null : d.category,
          d.kind,
          d.strike.excerpt.slice(0, 280),
          at,
          ...open,
        ),
    );
  if (d.action)
    statements.push(
      db
        .prepare(
          `INSERT INTO actions (id, account_id, kind, until, created_at) SELECT ?, ?, ?, ?, ? WHERE ${OPEN_REPORTS}`,
        )
        .bind(actionId, d.ownerId, d.action, d.until, at, ...open),
    );
  statements.push(decisionStatement(env, { ...d, strikeId, actionId }, OPEN_REPORTS, open));
  statements.push(
    db
      .prepare(
        "UPDATE reports SET status = ?, resolved_at = ?, resolved_by = ? WHERE kind = ? AND target_id = ? AND status = 'open'",
      )
      .bind(status, at, d.by, d.kind, d.targetId),
  );
  const results = await db.batch(statements);
  return (results[results.length - 2]!.meta.changes ?? 0) > 0;
}

export interface DecisionRow {
  id: string;
  source: string;
  kind: string;
  target_id: string;
  parent_id: string | null;
  owner_id: string;
  reason: string;
  category: string | null;
  outcome: string;
  content: string | null;
  account: string | null;
  until: string | null;
  rule: string;
  why: string;
  flags: string;
  scores: string;
  reporters: number;
  decided_at: string;
  by: string;
  strike_id: string | null;
  action_id: string | null;
  undone: number;
}

const DECISION_COLUMNS = `d.id, d.source, d.kind, d.target_id, d.parent_id, d.owner_id, d.reason, d.category,
  d.outcome, d.content, d.account, d.until, d.rule, d.why, d.flags, d.scores, d.reporters, d.decided_at, d.by,
  d.strike_id, d.action_id,
  EXISTS (SELECT 1 FROM decisions u WHERE u.undoes = d.id) AS undone`;

/** The newest decisions, for the admin log. */
export async function latestDecisions(env: Env, limit: number): Promise<DecisionRow[]> {
  const { results } = await env.MODERATION_DB.prepare(
    `SELECT ${DECISION_COLUMNS} FROM decisions d ORDER BY d.decided_at DESC, d.rowid DESC LIMIT ?`,
  )
    .bind(limit)
    .all<DecisionRow>();
  return results;
}

export function decisionRow(env: Env, id: string) {
  return env.MODERATION_DB.prepare(`SELECT ${DECISION_COLUMNS} FROM decisions d WHERE d.id = ?`)
    .bind(id)
    .first<DecisionRow>();
}

/** Report decisions that created one of these strikes (to restore their content). */
export async function decisionsByStrikes(env: Env, strikeIds: string[]): Promise<DecisionRow[]> {
  if (strikeIds.length === 0) return [];
  const { results } = await env.MODERATION_DB.prepare(
    `SELECT ${DECISION_COLUMNS} FROM decisions d
      WHERE d.strike_id IN (SELECT value FROM json_each(?)) AND d.source = 'report'`,
  )
    .bind(JSON.stringify(strikeIds))
    .all<DecisionRow>();
  return results;
}

/**
 * Reverses one decision: its strike and its warning or suspension are removed, and the undo is
 * written. Only once: false when it was already undone.
 */
export async function applyUndoRows(env: Env, original: DecisionRow, undo: DecisionInsert): Promise<boolean> {
  const db = env.MODERATION_DB;
  const notYet = "NOT EXISTS (SELECT 1 FROM decisions WHERE undoes = ?)";
  const results = await db.batch([
    db.prepare(`DELETE FROM strikes WHERE id = ? AND ${notYet}`).bind(original.strike_id ?? "", original.id),
    db.prepare(`DELETE FROM actions WHERE id = ? AND ${notYet}`).bind(original.action_id ?? "", original.id),
    decisionStatement(env, { ...undo, undoes: original.id }, notYet, [original.id]),
  ]);
  return (results[2]!.meta.changes ?? 0) > 0;
}

/** How many reported things and appeals still wait for the AI. */
export async function waitingCounts(env: Env): Promise<{ reports: number; appeals: number }> {
  const db = env.MODERATION_DB;
  const [reports, appeals] = await db.batch([
    db.prepare(
      "SELECT COUNT(*) AS n FROM (SELECT 1 FROM reports WHERE status = 'open' GROUP BY kind, target_id)",
    ),
    db.prepare("SELECT COUNT(*) AS n FROM appeals WHERE status = 'open'"),
  ]);
  return {
    reports: (reports!.results[0] as { n: number }).n,
    appeals: (appeals!.results[0] as { n: number }).n,
  };
}

/** Closes every open report about one thing (the super admin's emergency action). */
export async function closeReportRows(env: Env, kind: string, targetId: string, status: string, by: string) {
  await env.MODERATION_DB.prepare(
    "UPDATE reports SET status = ?, resolved_at = ?, resolved_by = ? WHERE kind = ? AND target_id = ? AND status = 'open'",
  )
    .bind(status, nowIso(), by, kind, targetId)
    .run();
}

/** A suspension until a time (the super admin's emergency action). */
export async function insertSuspension(env: Env, accountId: string, until: string): Promise<string> {
  const id = newId();
  await env.MODERATION_DB.prepare(
    "INSERT INTO actions (id, account_id, kind, until, created_at) VALUES (?, ?, 'suspension', ?, ?)",
  )
    .bind(id, accountId, until, nowIso())
    .run();
  return id;
}

/** Ends every running suspension of an account now. */
export async function endSuspensionRows(env: Env, accountId: string) {
  const at = nowIso();
  await env.MODERATION_DB.prepare(
    "UPDATE actions SET until = ? WHERE account_id = ? AND kind = 'suspension' AND until > ?",
  )
    .bind(at, accountId, at)
    .run();
}

// ---------------------------------------------------------------- appeals

export function openAppealOf(env: Env, accountId: string) {
  return env.MODERATION_DB.prepare("SELECT id FROM appeals WHERE account_id = ? AND status = 'open'")
    .bind(accountId)
    .first<{ id: string }>();
}

export async function insertAppeal(env: Env, accountId: string, text: string) {
  await env.MODERATION_DB.prepare(
    "INSERT INTO appeals (id, account_id, text, created_at) VALUES (?, ?, ?, ?)",
  )
    .bind(newId(), accountId, text, nowIso())
    .run();
}

export function latestAppealOf(env: Env, accountId: string) {
  return env.MODERATION_DB.prepare(
    "SELECT status, created_at FROM appeals WHERE account_id = ? ORDER BY created_at DESC LIMIT 1",
  )
    .bind(accountId)
    .first<{ status: string; created_at: string }>();
}

export interface AppealRow {
  id: string;
  account_id: string;
  text: string;
  created_at: string;
}

/**
 * Open appeals, oldest first; one account's only when `accountId` is given. Not those against a
 * suspension the super admin made by hand: those are theirs to answer.
 */
export async function openAppealRows(env: Env, limit: number, accountId?: string): Promise<AppealRow[]> {
  const { results } = await env.MODERATION_DB.prepare(
    `SELECT id, account_id, text, created_at FROM appeals p
      WHERE status = 'open' AND (?1 IS NULL OR account_id = ?1)
        AND NOT EXISTS (SELECT 1 FROM actions a JOIN decisions d ON d.action_id = a.id AND d.source = 'admin'
                         WHERE a.account_id = p.account_id AND a.kind = 'suspension' AND a.until > ?3)
      ORDER BY created_at LIMIT ?2`,
  )
    .bind(accountId ?? null, limit, nowIso())
    .all<AppealRow>();
  return results;
}

export interface CauseRows {
  suspension: { id: string; created_at: string; until: string } | null;
  strikes: { id: string; category: string; excerpt: string; created_at: string }[];
}

/**
 * What an appeal is about: the account's running suspension (the newest), and the strikes in
 * the 30 days up to it, newest first (the first one is the one that caused it).
 */
export async function appealCauseRows(env: Env, accountId: string, windowMs: number): Promise<CauseRows> {
  const suspension = await env.MODERATION_DB.prepare(
    `SELECT id, created_at, until FROM actions WHERE account_id = ? AND kind = 'suspension' AND until > ?
      ORDER BY created_at DESC LIMIT 1`,
  )
    .bind(accountId, nowIso())
    .first<{ id: string; created_at: string; until: string }>();
  if (!suspension) return { suspension: null, strikes: [] };
  const since = new Date(Date.parse(suspension.created_at) - windowMs).toISOString();
  const { results } = await env.MODERATION_DB.prepare(
    `SELECT id, COALESCE(detail, category) AS category, excerpt, created_at FROM strikes
      WHERE account_id = ? AND created_at <= ? AND created_at > ? ORDER BY created_at DESC LIMIT 10`,
  )
    .bind(accountId, suspension.created_at, since)
    .all<{ id: string; category: string; excerpt: string; created_at: string }>();
  return { suspension, strikes: results };
}

/**
 * Answers an appeal in one go. Accepted: the mistaken strikes and the suspension are removed
 * (the account is as if they never happened; the decision log keeps the history). Only while
 * the appeal is open: true when it was answered now.
 */
export async function answerAppealRows(
  env: Env,
  appealId: string,
  accept: boolean,
  remove: { strikeIds: string[]; suspensionId: string | null },
  decision: DecisionInsert,
): Promise<boolean> {
  const db = env.MODERATION_DB;
  const open = "EXISTS (SELECT 1 FROM appeals WHERE id = ? AND status = 'open')";
  const statements: D1PreparedStatement[] = [];
  if (accept) {
    statements.push(
      db
        .prepare(`DELETE FROM strikes WHERE id IN (SELECT value FROM json_each(?)) AND ${open}`)
        .bind(JSON.stringify(remove.strikeIds), appealId),
      db.prepare(`DELETE FROM actions WHERE id = ? AND ${open}`).bind(remove.suspensionId ?? "", appealId),
    );
  }
  statements.push(decisionStatement(env, decision, open, [appealId]));
  statements.push(
    db
      .prepare(
        "UPDATE appeals SET status = ?, decided_at = ?, decided_by = ? WHERE id = ? AND status = 'open'",
      )
      .bind(accept ? "accepted" : "rejected", nowIso(), decision.by, appealId),
  );
  const results = await db.batch(statements);
  return (results[results.length - 1]!.meta.changes ?? 0) > 0;
}

/** The super admin's emergency answer: lifts every running suspension when accepted. */
export async function decideAppealRow(env: Env, id: string, accept: boolean, by: string) {
  const row = await env.MODERATION_DB.prepare(
    "SELECT account_id FROM appeals WHERE id = ? AND status = 'open'",
  )
    .bind(id)
    .first<{ account_id: string }>();
  if (!row) return null;
  await env.MODERATION_DB.prepare(
    "UPDATE appeals SET status = ?, decided_at = ?, decided_by = ? WHERE id = ?",
  )
    .bind(accept ? "accepted" : "rejected", nowIso(), by, id)
    .run();
  if (accept) await endSuspensionRows(env, row.account_id);
  return row.account_id;
}

/** Whose reported thing this is (from its reports), or "". */
export async function ownerOfReported(env: Env, kind: string, targetId: string): Promise<string> {
  const row = await env.MODERATION_DB.prepare(
    "SELECT MAX(owner_id) AS owner_id FROM reports WHERE kind = ? AND target_id = ?",
  )
    .bind(kind, targetId)
    .first<{ owner_id: string | null }>();
  return row?.owner_id ?? "";
}
