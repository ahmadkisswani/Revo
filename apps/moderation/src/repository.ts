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
    targetCreatedAt: string | null;
  },
) {
  await env.MODERATION_DB.prepare(
    `INSERT INTO reports (id, reporter_id, kind, target_id, parent_id, owner_id, reason, note, snippet, created_at,
       target_created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (reporter_id, kind, target_id) DO NOTHING`,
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
      r.targetCreatedAt,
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

/**
 * Everyone who reported this thing, and the owner's other things as spam or scam in the window:
 * the API looks up their account ages so new accounts don't count (ADR 0067).
 */
export async function reporterIdsFor(
  env: Env,
  kind: string,
  targetId: string,
  ownerId: string,
  since: string,
) {
  const { results } = await env.MODERATION_DB.prepare(
    `SELECT DISTINCT reporter_id FROM reports
      WHERE (kind = ?1 AND target_id = ?2)
         OR (owner_id = ?3 AND reason IN ('spam', 'scam') AND created_at > ?4)
      LIMIT 300`,
  )
    .bind(kind, targetId, ownerId, since)
    .all<{ reporter_id: string }>();
  return results.map((r) => r.reporter_id);
}

export interface ReportCaseRow {
  parent_id: string | null;
  owner_id: string;
  snippet: string;
  reasons: string;
  first_at: string;
  target_created_at: string | null;
  reporters: number;
}

/**
 * One reported thing: its open reports together, and how many different people ever reported it,
 * not counting `untrusted` reporters (new accounts).
 */
export function reportCaseRow(env: Env, kind: string, targetId: string, untrusted: string[]) {
  return env.MODERATION_DB.prepare(
    `SELECT MAX(parent_id) AS parent_id, MAX(owner_id) AS owner_id, MAX(snippet) AS snippet,
            GROUP_CONCAT(DISTINCT reason) AS reasons, MIN(created_at) AS first_at,
            MAX(target_created_at) AS target_created_at,
            (SELECT COUNT(DISTINCT reporter_id) FROM reports a WHERE a.kind = ?1 AND a.target_id = ?2
               AND a.reporter_id NOT IN (SELECT value FROM json_each(?3))) AS reporters
       FROM reports WHERE kind = ?1 AND target_id = ?2 AND status = 'open' HAVING COUNT(*) > 0`,
  )
    .bind(kind, targetId, JSON.stringify(untrusted))
    .first<ReportCaseRow>();
}

/**
 * The text hash of the latest decision on this thing that acted on the account and was not
 * reversed (an undo or an accepted appeal), or null.
 */
export async function lastActedHash(env: Env, kind: string, targetId: string): Promise<string | null> {
  const row = await env.MODERATION_DB.prepare(
    `SELECT d.text_hash FROM decisions d
      WHERE d.kind = ? AND d.target_id = ? AND d.source = 'report' AND d.account IN ('strike', 'warning', 'suspension', 'ban')
        AND NOT EXISTS (SELECT 1 FROM decisions u WHERE u.undoes = d.id)
      ORDER BY d.decided_at DESC LIMIT 1`,
  )
    .bind(kind, targetId)
    .first<{ text_hash: string | null }>();
  return row?.text_hash ?? null;
}

export interface HistoryRow {
  strikes30: number;
  warned30: boolean;
  suspensions: number;
  last_until: string | null;
  running_start: string | null;
  spam_items: number;
  spam_reporters: number;
}

/**
 * What the rules need to know about an account's past. The spam pattern counts only the owner's
 * OTHER things, reports that were not dismissed, and reporters not in `untrusted`.
 */
export async function historyRow(
  env: Env,
  accountId: string,
  since: string,
  exclude: { kind: string; targetId: string },
  untrusted: string[],
): Promise<HistoryRow> {
  const db = env.MODERATION_DB;
  const [strikes, warning, suspensions, spam] = await db.batch([
    db
      .prepare("SELECT COUNT(*) AS n FROM strikes WHERE account_id = ? AND created_at > ?")
      .bind(accountId, since),
    db
      .prepare(
        "SELECT COUNT(*) AS n FROM actions WHERE account_id = ? AND kind = 'warning' AND created_at > ?",
      )
      .bind(accountId, since),
    db
      .prepare(
        `SELECT COUNT(*) AS n, MAX(until) AS last_until, MAX(CASE WHEN until > ?2 THEN created_at END) AS running_start
           FROM actions WHERE account_id = ?1 AND kind = 'suspension'`,
      )
      .bind(accountId, nowIso()),
    db
      .prepare(
        `WITH spam AS (
           SELECT kind, target_id, reporter_id FROM reports
            WHERE owner_id = ?1 AND reason IN ('spam', 'scam') AND created_at > ?2 AND status != 'dismissed'
              AND NOT (kind = ?3 AND target_id = ?4)
              AND reporter_id NOT IN (SELECT value FROM json_each(?5))),
         items AS (SELECT kind, target_id FROM spam GROUP BY kind, target_id HAVING COUNT(DISTINCT reporter_id) >= 2)
         SELECT (SELECT COUNT(*) FROM items) AS n,
                (SELECT COUNT(DISTINCT s.reporter_id) FROM spam s JOIN items i ON i.kind = s.kind AND i.target_id = s.target_id) AS people`,
      )
      .bind(accountId, since, exclude.kind, exclude.targetId, JSON.stringify(untrusted)),
  ]);
  const s = suspensions!.results[0] as { n: number; last_until: string | null; running_start: string | null };
  const p = spam!.results[0] as { n: number; people: number };
  return {
    strikes30: (strikes!.results[0] as { n: number }).n,
    warned30: (warning!.results[0] as { n: number }).n > 0,
    suspensions: s.n,
    last_until: s.last_until,
    running_start: s.running_start,
    spam_items: p.n,
    spam_reporters: p.people,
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
  textHash?: string | null;
}

/** The decision row; `where` makes it conditional (… WHERE <where>), with its own values. */
function decisionStatement(env: Env, d: DecisionInsert, where = "1", values: unknown[] = []) {
  return env.MODERATION_DB.prepare(
    `INSERT INTO decisions (id, source, kind, target_id, parent_id, owner_id, reason, category, outcome,
       content, account, until, rule, why, flags, scores, reporters, reported_at, decided_at, by, undoes,
       strike_id, action_id, text_hash)
     SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${where}`,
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
    d.textHash ?? null,
    ...values,
  );
}

export async function insertDecision(env: Env, d: DecisionInsert) {
  await decisionStatement(env, d).run();
}

/**
 * strikes.category keeps its first five kinds and says how much a strike weighs (ADR 0066): an
 * old kind stays as it is; a newer kind (harassment, threat, spam, scam) is "words" (normal) or
 * "violence" (serious), with the real kind in `detail`.
 */
function strikeColumns(category: string, serious: boolean): [string, string | null] {
  if (["words", "hate", "sexual", "child", "violence"].includes(category)) return [category, null];
  return [serious ? "violence" : "words", category];
}

const OPEN_REPORTS = "EXISTS (SELECT 1 FROM reports WHERE kind = ? AND target_id = ? AND status = 'open')";

/**
 * Writes a report decision in one go: the strike, the warning or suspension, the decision and
 * the closed reports. Only while the reports are still open, so running it twice (a retry, two
 * runs at once) gives one strike, never two. True when it was written now.
 */
export async function applyReportRows(
  env: Env,
  d: DecisionInsert & {
    strike: { excerpt: string; serious: boolean } | null;
    action: "warning" | "suspension" | null;
  },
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
          // The weight, the real kind when the old column can't hold it (ADR 0066), and where it was.
          ...strikeColumns(d.category, d.strike.serious),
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

/**
 * The newest decisions, for the admin log, with the text that was judged: the strike's excerpt,
 * else what was reported (admins may read reported content, ADR 0031), else the appeal's text.
 */
export async function latestDecisions(
  env: Env,
  limit: number,
): Promise<(DecisionRow & { excerpt: string | null })[]> {
  const { results } = await env.MODERATION_DB.prepare(
    `SELECT ${DECISION_COLUMNS},
            COALESCE((SELECT s.excerpt FROM strikes s WHERE s.id = d.strike_id),
                     (SELECT r.snippet FROM reports r WHERE r.kind = d.kind AND r.target_id = d.target_id
                       ORDER BY r.created_at DESC LIMIT 1),
                     (SELECT a.text FROM appeals a WHERE a.id = d.target_id)) AS excerpt
       FROM decisions d ORDER BY d.decided_at DESC, d.rowid DESC LIMIT ?`,
  )
    .bind(limit)
    .all<DecisionRow & { excerpt: string | null }>();
  return results;
}

/** Decisions since a time (every kind, like the log's rows), and how many took something down. */
export async function decidedSince(env: Env, since: string) {
  const row = await env.MODERATION_DB.prepare(
    `SELECT COUNT(*) AS decided, COALESCE(SUM(content = 'removed'), 0) AS removed, MAX(decided_at) AS last_at
       FROM decisions WHERE decided_at >= ?`,
  )
    .bind(since)
    .first<{ decided: number; removed: number; last_at: string | null }>();
  const last = await env.MODERATION_DB.prepare(
    "SELECT decided_at AS at FROM decisions WHERE by = 'ai' ORDER BY decided_at DESC LIMIT 1",
  ).first<{ at: string | null }>();
  return { decided: row?.decided ?? 0, removed: row?.removed ?? 0, lastAiAt: last?.at ?? null };
}

/** One person's own decisions, newest first, with their own text that was acted on (their standing page). */
export async function decisionsOf(
  env: Env,
  ownerId: string,
  limit: number,
): Promise<(DecisionRow & { excerpt: string | null })[]> {
  const { results } = await env.MODERATION_DB.prepare(
    `SELECT ${DECISION_COLUMNS}, s.excerpt FROM decisions d LEFT JOIN strikes s ON s.id = d.strike_id
      WHERE d.owner_id = ? AND d.outcome NOT IN ('no_action', 'referred')
      ORDER BY d.decided_at DESC, d.rowid DESC LIMIT ?`,
  )
    .bind(ownerId, limit)
    .all<DecisionRow & { excerpt: string | null }>();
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

/** Someone's strikes and warning in the window, and their suspensions (their standing page). */
export async function standingRow(env: Env, accountId: string, since: string) {
  const db = env.MODERATION_DB;
  const [strikes, warning, suspensions] = await db.batch([
    db
      .prepare("SELECT COUNT(*) AS n FROM strikes WHERE account_id = ? AND created_at > ?")
      .bind(accountId, since),
    db
      .prepare(
        "SELECT COUNT(*) AS n FROM actions WHERE account_id = ? AND kind = 'warning' AND created_at > ?",
      )
      .bind(accountId, since),
    db
      .prepare(
        "SELECT COUNT(*) AS n, MAX(CASE WHEN until > ?2 THEN until END) AS running FROM actions WHERE account_id = ?1 AND kind = 'suspension'",
      )
      .bind(accountId, nowIso()),
  ]);
  const s = suspensions!.results[0] as { n: number; running: string | null };
  return {
    strikes30: (strikes!.results[0] as { n: number }).n,
    warned30: (warning!.results[0] as { n: number }).n > 0,
    suspensions: s.n,
    suspendedUntil: s.running,
  };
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

export async function insertAppeal(env: Env, accountId: string, text: string, decisionId: string | null) {
  await env.MODERATION_DB.prepare(
    "INSERT INTO appeals (id, account_id, text, created_at, decision_id) VALUES (?, ?, ?, ?, ?)",
  )
    .bind(newId(), accountId, text, nowIso(), decisionId)
    .run();
}

export function latestAppealOf(env: Env, accountId: string) {
  return env.MODERATION_DB.prepare(
    `SELECT status, created_at, decided_at, decision_id, ai_rule FROM appeals WHERE account_id = ?
      ORDER BY created_at DESC LIMIT 1`,
  )
    .bind(accountId)
    .first<{
      status: string;
      created_at: string;
      decided_at: string | null;
      decision_id: string | null;
      ai_rule: string | null;
    }>();
}

export interface AppealRow {
  id: string;
  account_id: string;
  text: string;
  created_at: string;
  decision_id: string | null;
  ai_rule: string | null;
}

/**
 * Open appeals for the AI, oldest first; one account's only when `accountId` is given. Not those
 * already handed to the super admin, nor those against a suspension the super admin made by hand.
 */
export async function openAppealRows(env: Env, limit: number, accountId?: string): Promise<AppealRow[]> {
  const { results } = await env.MODERATION_DB.prepare(
    `SELECT id, account_id, text, created_at, decision_id, ai_rule FROM appeals p
      WHERE status = 'open' AND ai_rule IS NULL AND (?1 IS NULL OR account_id = ?1)
        AND NOT EXISTS (SELECT 1 FROM actions a JOIN decisions d ON d.action_id = a.id AND d.source = 'admin'
                         WHERE a.account_id = p.account_id AND a.kind = 'suspension' AND a.until > ?3)
      ORDER BY created_at LIMIT ?2`,
  )
    .bind(accountId ?? null, limit, nowIso())
    .all<AppealRow>();
  return results;
}

/** Open appeals a person must answer (the super admin): handed over by the AI, or against their own suspension. */
export async function humanAppealRows(env: Env, limit: number): Promise<AppealRow[]> {
  const { results } = await env.MODERATION_DB.prepare(
    `SELECT id, account_id, text, created_at, decision_id, ai_rule FROM appeals p
      WHERE status = 'open' AND (ai_rule IS NOT NULL
        OR EXISTS (SELECT 1 FROM actions a JOIN decisions d ON d.action_id = a.id AND d.source = 'admin'
                    WHERE a.account_id = p.account_id AND a.kind = 'suspension' AND a.until > ?2))
      ORDER BY created_at LIMIT ?1`,
  )
    .bind(limit, nowIso())
    .all<AppealRow>();
  return results;
}

export interface CauseRows {
  suspension: { id: string; created_at: string; until: string } | null;
  /** The warning the appealed decision gave, to remove with it. */
  warningId: string | null;
  strikes: { id: string; category: string; excerpt: string; created_at: string }[];
}

/**
 * What an appeal is about. About one decision: its strike (and its warning or suspension). Else:
 * the running suspension (the newest), and the strikes in the window up to it, newest first (the
 * first one caused it).
 */
export async function appealCauseRows(
  env: Env,
  accountId: string,
  windowMs: number,
  decisionId: string | null,
): Promise<CauseRows> {
  const db = env.MODERATION_DB;
  if (decisionId) {
    const d = await db
      .prepare(
        `SELECT d.strike_id, d.action_id, a.kind AS action_kind, a.created_at AS action_at, a.until AS action_until,
                s.id AS sid, COALESCE(s.detail, s.category) AS scat, s.excerpt, s.created_at AS sat
           FROM decisions d LEFT JOIN actions a ON a.id = d.action_id LEFT JOIN strikes s ON s.id = d.strike_id
          WHERE d.id = ? AND d.owner_id = ?`,
      )
      .bind(decisionId, accountId)
      .first<{
        action_id: string | null;
        action_kind: string | null;
        action_at: string | null;
        action_until: string | null;
        sid: string | null;
        scat: string;
        excerpt: string;
        sat: string;
      }>();
    if (!d) return { suspension: null, warningId: null, strikes: [] };
    const running = d.action_kind === "suspension" && (d.action_until ?? "") > nowIso();
    return {
      suspension: running ? { id: d.action_id!, created_at: d.action_at!, until: d.action_until! } : null,
      warningId: d.action_kind === "warning" ? d.action_id : null,
      strikes: d.sid ? [{ id: d.sid, category: d.scat, excerpt: d.excerpt, created_at: d.sat }] : [],
    };
  }
  const suspension = await db
    .prepare(
      `SELECT id, created_at, until FROM actions WHERE account_id = ? AND kind = 'suspension' AND until > ?
        ORDER BY created_at DESC LIMIT 1`,
    )
    .bind(accountId, nowIso())
    .first<{ id: string; created_at: string; until: string }>();
  if (!suspension) return { suspension: null, warningId: null, strikes: [] };
  const since = new Date(Date.parse(suspension.created_at) - windowMs).toISOString();
  const { results } = await db
    .prepare(
      `SELECT id, COALESCE(detail, category) AS category, excerpt, created_at FROM strikes
        WHERE account_id = ? AND created_at <= ? AND created_at > ? ORDER BY created_at DESC LIMIT 10`,
    )
    .bind(accountId, suspension.created_at, since)
    .all<{ id: string; category: string; excerpt: string; created_at: string }>();
  return { suspension, warningId: null, strikes: results };
}

/**
 * Answers an appeal in one go, only while it is open and not handed over: true when written now.
 * accept: the mistaken strikes and actions go (the decision log keeps the history), and each
 * reversed report decision gets a row pointing at it. human: it stays open for the super admin.
 */
export async function answerAppealRows(
  env: Env,
  appealId: string,
  answer: "accept" | "reject" | "human",
  remove: { strikeIds: string[]; actionIds: string[] },
  decision: DecisionInsert,
  reversed: DecisionInsert[],
): Promise<boolean> {
  const db = env.MODERATION_DB;
  const open = "EXISTS (SELECT 1 FROM appeals WHERE id = ? AND status = 'open' AND ai_rule IS NULL)";
  const statements: D1PreparedStatement[] = [];
  if (answer === "accept") {
    statements.push(
      db
        .prepare(`DELETE FROM strikes WHERE id IN (SELECT value FROM json_each(?)) AND ${open}`)
        .bind(JSON.stringify(remove.strikeIds), appealId),
      db
        .prepare(`DELETE FROM actions WHERE id IN (SELECT value FROM json_each(?)) AND ${open}`)
        .bind(JSON.stringify(remove.actionIds), appealId),
      ...reversed.map((r) => decisionStatement(env, r, open, [appealId])),
    );
  }
  statements.push(decisionStatement(env, decision, open, [appealId]));
  statements.push(
    answer === "human"
      ? db
          .prepare("UPDATE appeals SET ai_rule = ? WHERE id = ? AND status = 'open' AND ai_rule IS NULL")
          .bind(decision.rule, appealId)
      : db
          .prepare(
            "UPDATE appeals SET status = ?, decided_at = ?, decided_by = ? WHERE id = ? AND status = 'open' AND ai_rule IS NULL",
          )
          .bind(answer === "accept" ? "accepted" : "rejected", nowIso(), decision.by, appealId),
  );
  const results = await db.batch(statements);
  return (results[results.length - 1]!.meta.changes ?? 0) > 0;
}

/** The super admin answers an open appeal: accepted lifts every running suspension. */
export async function decideAppealRow(env: Env, id: string, accept: boolean, by: string) {
  const row = await env.MODERATION_DB.prepare(
    "SELECT account_id, decision_id FROM appeals WHERE id = ? AND status = 'open'",
  )
    .bind(id)
    .first<{ account_id: string; decision_id: string | null }>();
  if (!row) return null;
  // Only while open: two clicks at once answer once.
  const updated = await env.MODERATION_DB.prepare(
    "UPDATE appeals SET status = ?, decided_at = ?, decided_by = ? WHERE id = ? AND status = 'open'",
  )
    .bind(accept ? "accepted" : "rejected", nowIso(), by, id)
    .run();
  if ((updated.meta.changes ?? 0) === 0) return null;
  // An appeal about one decision only reverses that decision (its strike and action), never
  // other suspensions; an appeal about the suspension lifts it.
  if (accept && row.decision_id === null) await endSuspensionRows(env, row.account_id);
  return { accountId: row.account_id, decisionId: row.decision_id };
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
