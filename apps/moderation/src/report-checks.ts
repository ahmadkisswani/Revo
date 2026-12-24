import type { ModerationCategory } from "@revo/contracts";
import type { CheckEnv } from "./check";
import { openAiFlags, openAiVerdict } from "./openai";
import { recordStrike } from "./standing";
import { hasBadWords } from "./words";

/**
 * The AI reads reported things (ADR 0046). It takes something down only when it is sure:
 * - anything Revo always blocks (hate, sexual, child abuse, graphic violence, bad words), or
 * - the model flags exactly what people reported it for (e.g. harassment reported as harassment).
 * Everything else stays open for an admin, with the model's note. It judges the content, never
 * the number of reports, so a crowd reporting a clean post can't get it removed.
 */
const REASON_FLAGS: Record<string, string[]> = {
  harassment: ["harassment", "harassment/threatening"],
  hate: ["hate", "hate/threatening"],
  sexual: ["sexual", "sexual/minors"],
  violence: ["violence", "violence/graphic"],
};

/** Kinds the app can take down by itself; a reported person always goes to an admin. */
const REMOVABLE = new Set(["post", "comment", "listing", "group", "message"]);

export interface RemoveDecision {
  kind: string;
  targetId: string;
  parentId: string | null;
  ownerId: string;
  snippet: string;
  /** The strike the owner gets: serious ones count as serious, the rest as a normal strike. */
  category: ModerationCategory;
  flags: string[];
}

type Verdict =
  { verdict: "removed" | "strike"; category: ModerationCategory } | { verdict: "flagged" | "clean" };

export function decide(kind: string, reasons: string[], flags: string[]): Verdict {
  const serious = openAiVerdict({
    flagged: flags.length > 0,
    categories: Object.fromEntries(flags.map((f) => [f, true])),
  });
  const matched = reasons.some((reason) => (REASON_FLAGS[reason] ?? []).some((flag) => flags.includes(flag)));
  if (REMOVABLE.has(kind) && (serious || matched))
    return { verdict: "removed", category: serious ?? "words" };
  // A reported person with a serious profile: a strike (the account's history decides the
  // warning, suspension or ban). An admin still clears the profile itself.
  if (kind === "person" && serious) return { verdict: "strike", category: serious };
  return { verdict: flags.length > 0 ? "flagged" : "clean" };
}

/**
 * Checks up to `limit` open reported things not yet checked (or reported again since).
 * Writes the verdict, and returns what should be taken down; the API does that and then
 * gives the strike. If the model can't answer now, the thing waits for the next run.
 */
export async function checkReports(env: CheckEnv, limit: number): Promise<RemoveDecision[]> {
  const { results } = await env.MODERATION_DB.prepare(
    `SELECT r.kind, r.target_id, MAX(r.parent_id) AS parent_id, MAX(r.owner_id) AS owner_id,
            MAX(r.snippet) AS snippet, GROUP_CONCAT(DISTINCT r.reason) AS reasons
       FROM reports r LEFT JOIN report_checks c ON c.kind = r.kind AND c.target_id = r.target_id
      WHERE r.status = 'open'
      GROUP BY r.kind, r.target_id
     HAVING MAX(c.checked_at) IS NULL OR MAX(r.created_at) > MAX(c.checked_at)
      ORDER BY COUNT(*) DESC, MIN(r.created_at) LIMIT ?`,
  )
    .bind(limit)
    .all<{
      kind: string;
      target_id: string;
      parent_id: string | null;
      owner_id: string;
      snippet: string;
      reasons: string;
    }>();

  const remove: RemoveDecision[] = [];
  for (const row of results) {
    const text = row.snippet.trim();
    let flags: string[] | undefined;
    if (!text || text === "[media]")
      flags = []; // photos were already checked when sent
    else if (hasBadWords(text)) flags = ["words"];
    else flags = await openAiFlags(env, text.slice(0, 2000));
    if (flags === undefined) continue; // the model is down or has no key: try next run

    const result =
      flags.includes("words") && REMOVABLE.has(row.kind)
        ? ({ verdict: "removed", category: "words" } as const)
        : decide(row.kind, row.reasons.split(","), flags);
    // A removal is written when the API confirms it; until then it would be retried.
    if (result.verdict === "removed") {
      remove.push({
        kind: row.kind,
        targetId: row.target_id,
        parentId: row.parent_id,
        ownerId: row.owner_id,
        snippet: text,
        category: result.category,
        flags,
      });
    }
    if (result.verdict === "strike") {
      await recordStrike(env, row.owner_id, result.category, `[reported profile] ${text}`);
    }
    await saveCheck(env, row.kind, row.target_id, result.verdict === "clean" ? "clean" : "flagged", flags);
  }
  return remove;
}

export async function saveCheck(
  env: CheckEnv,
  kind: string,
  targetId: string,
  verdict: string,
  flags: string[],
) {
  await env.MODERATION_DB.prepare(
    `INSERT INTO report_checks (kind, target_id, verdict, flags, checked_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (kind, target_id) DO UPDATE SET verdict = excluded.verdict, flags = excluded.flags,
       checked_at = excluded.checked_at`,
  )
    .bind(kind, targetId, verdict, JSON.stringify(flags), new Date().toISOString())
    .run();
}
