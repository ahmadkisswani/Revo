import type { AppealItem, ReportGroup, ReportInput } from "@revo/contracts";
import type { CheckEnv } from "./check";

type Env = CheckEnv;
const now = () => new Date().toISOString();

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
  await env.MODERATION_DB.prepare(
    `INSERT INTO reports (id, reporter_id, kind, target_id, parent_id, owner_id, reason, note, snippet, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (reporter_id, kind, target_id) DO NOTHING`,
  )
    .bind(
      crypto.randomUUID(),
      input.reporterId,
      input.kind,
      input.targetId,
      input.parentId ?? null,
      input.ownerId,
      input.reason,
      (input.note ?? "").slice(0, 500),
      (input.snippet ?? "").slice(0, 300),
      now(),
    )
    .run();
}

/** Open reports, one row per reported thing, most reported first. */
export async function openReports(env: Env): Promise<ReportGroup[]> {
  const { results } = await env.MODERATION_DB.prepare(
    `SELECT kind, target_id, MAX(parent_id) AS parent_id, MAX(owner_id) AS owner_id, MAX(snippet) AS snippet,
            COUNT(*) AS count, GROUP_CONCAT(DISTINCT reason) AS reasons, MIN(created_at) AS first_at,
            GROUP_CONCAT(NULLIF(note, ''), ' | ') AS notes,
            (SELECT c.verdict FROM report_checks c WHERE c.kind = reports.kind AND c.target_id = reports.target_id) AS ai_verdict,
            (SELECT c.flags FROM report_checks c WHERE c.kind = reports.kind AND c.target_id = reports.target_id) AS ai_flags
       FROM reports WHERE status = 'open'
      GROUP BY kind, target_id ORDER BY count DESC, first_at LIMIT 100`,
  ).all<{
    kind: ReportGroup["kind"];
    target_id: string;
    parent_id: string | null;
    owner_id: string;
    snippet: string;
    count: number;
    reasons: string;
    first_at: string;
    notes: string | null;
    ai_verdict: string | null;
    ai_flags: string | null;
  }>();
  return results.map((r) => ({
    kind: r.kind,
    targetId: r.target_id,
    parentId: r.parent_id,
    ownerId: r.owner_id,
    snippet: r.snippet,
    count: r.count,
    reasons: r.reasons.split(","),
    firstAt: r.first_at,
    notes: r.notes ? r.notes.slice(0, 600) : "",
    ai:
      r.ai_verdict === "flagged" || r.ai_verdict === "clean"
        ? { verdict: r.ai_verdict, flags: JSON.parse(r.ai_flags ?? "[]") as string[] }
        : null,
  }));
}

/** Closes every open report about one thing. */
export async function closeReports(
  env: Env,
  kind: string,
  targetId: string,
  status: "dismissed" | "removed",
  by: string,
) {
  await env.MODERATION_DB.prepare(
    "UPDATE reports SET status = ?, resolved_at = ?, resolved_by = ? WHERE kind = ? AND target_id = ? AND status = 'open'",
  )
    .bind(status, now(), by, kind, targetId)
    .run();
}

/** An admin suspends someone for some days (or for good with days = 0). */
export async function suspend(env: Env, accountId: string, days: number) {
  const until =
    days > 0 ? new Date(Date.now() + days * 86_400_000).toISOString() : "9999-12-31T00:00:00.000Z";
  await env.MODERATION_DB.prepare(
    "INSERT INTO actions (id, account_id, kind, until, created_at) VALUES (?, ?, 'suspension', ?, ?)",
  )
    .bind(crypto.randomUUID(), accountId, until, now())
    .run();
}

/** Ends every running suspension of an account (an accepted appeal). */
export async function liftSuspension(env: Env, accountId: string) {
  const at = now();
  await env.MODERATION_DB.prepare(
    "UPDATE actions SET until = ? WHERE account_id = ? AND kind = 'suspension' AND until > ?",
  )
    .bind(at, accountId, at)
    .run();
}

/** A suspended person explains why the decision is wrong; one open appeal at a time. */
export async function addAppeal(env: Env, accountId: string, text: string): Promise<"ok" | "open"> {
  const open = await env.MODERATION_DB.prepare(
    "SELECT 1 AS x FROM appeals WHERE account_id = ? AND status = 'open'",
  )
    .bind(accountId)
    .first();
  if (open) return "open";
  await env.MODERATION_DB.prepare(
    "INSERT INTO appeals (id, account_id, text, created_at) VALUES (?, ?, ?, ?)",
  )
    .bind(crypto.randomUUID(), accountId, text.slice(0, 1000), now())
    .run();
  return "ok";
}

export async function myAppeal(
  env: Env,
  accountId: string,
): Promise<{ status: string; createdAt: string } | null> {
  const row = await env.MODERATION_DB.prepare(
    "SELECT status, created_at FROM appeals WHERE account_id = ? ORDER BY created_at DESC LIMIT 1",
  )
    .bind(accountId)
    .first<{ status: string; created_at: string }>();
  return row ? { status: row.status, createdAt: row.created_at } : null;
}

export async function openAppeals(env: Env): Promise<AppealItem[]> {
  const { results } = await env.MODERATION_DB.prepare(
    `SELECT a.id, a.account_id, a.text, a.created_at,
            (SELECT MAX(until) FROM actions WHERE account_id = a.account_id AND kind = 'suspension') AS until,
            (SELECT COUNT(*) FROM strikes WHERE account_id = a.account_id) AS strikes
       FROM appeals a WHERE a.status = 'open' ORDER BY a.created_at LIMIT 100`,
  ).all<{
    id: string;
    account_id: string;
    text: string;
    created_at: string;
    until: string | null;
    strikes: number;
  }>();
  return results.map((r) => ({
    id: r.id,
    accountId: r.account_id,
    text: r.text,
    createdAt: r.created_at,
    suspendedUntil: r.until,
    strikes: r.strikes,
  }));
}

/** Accept (the suspension ends now) or reject an appeal. */
/** Returns whose appeal it was, or null if there is no open appeal with this id. */
export async function decideAppeal(
  env: Env,
  id: string,
  accept: boolean,
  by: string,
): Promise<string | null> {
  const row = await env.MODERATION_DB.prepare(
    "SELECT account_id FROM appeals WHERE id = ? AND status = 'open'",
  )
    .bind(id)
    .first<{ account_id: string }>();
  if (!row) return null;
  await env.MODERATION_DB.prepare(
    "UPDATE appeals SET status = ?, decided_at = ?, decided_by = ? WHERE id = ?",
  )
    .bind(accept ? "accepted" : "rejected", now(), by, id)
    .run();
  if (accept) await liftSuspension(env, row.account_id);
  return row.account_id;
}
