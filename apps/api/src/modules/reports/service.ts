import type { ReportInput } from "@revo/contracts";
import type { Env } from "../../env";
import { isSuperAdmin } from "../admin/roles";
import { ApiError } from "../../lib/errors";
import { photoStore } from "../../lib/photos";
import { accountAgesByIds } from "../auth/public";
import { adminReplaceMessage, messageForReportOf } from "../chats/public";
import { chatFor } from "../chats/service";
import { adminRemoveGroup, adminRestoreGroup, groupForReport } from "../groups/public";
import { canReadGroup } from "../groups/service";
import { adminReopenListing, listingForReportOf } from "../market/public";
import { adminCloseListing } from "../market/service";
import { adminClearBio, profileForReportOf } from "../people/public";
import { commentForReport, postForReport } from "../posts/public";
import { deleteComment, deletePost } from "../posts/service";

/** Marks a chat message an admin took down (the thread shows "Message removed"). */
export const REMOVED_MESSAGE = "[removed]";

interface Target {
  ownerId: string;
  snippet: string;
  parentId: string | null;
  /** When the thing was made; null when unknown (a profile). ADR 0067 rules R5 and R12 use it. */
  targetCreatedAt: string | null;
}

/**
 * Finds what is being reported, on the server: the owner and a short text are never taken
 * from the reporter. The reporter must be able to see the thing (ADR 0031).
 */
async function findTarget(env: Env, me: string, input: ReportInput): Promise<Target> {
  const id = input.targetId;
  const parent = input.parentId ?? null;
  const missing = () => ApiError.notFound("Nothing to report");
  switch (input.kind) {
    case "post": {
      const row = await postForReport(env, id);
      if (!row || (row.groupId && !(await canReadGroup(env, me, row.groupId)))) throw missing();
      // A photo-only post has no text (null): the report still works, marked as media.
      return {
        ownerId: row.authorId,
        snippet: row.body || "[media]",
        parentId: null,
        targetCreatedAt: row.createdAt,
      };
    }
    case "comment": {
      if (!parent) throw missing();
      const row = await commentForReport(env, id, parent);
      if (!row || (row.groupId && !(await canReadGroup(env, me, row.groupId)))) throw missing();
      return {
        ownerId: row.authorId,
        snippet: row.body || "[media]",
        parentId: parent,
        targetCreatedAt: row.createdAt,
      };
    }
    case "listing": {
      const row = await listingForReportOf(env, id);
      if (!row) throw missing();
      return { ownerId: row.sellerId, snippet: row.title, parentId: null, targetCreatedAt: row.createdAt };
    }
    case "person": {
      const row = await profileForReportOf(env, id);
      if (!row) throw missing();
      return {
        ownerId: id,
        snippet: `${row.displayName} @${row.username} ${row.bio ?? ""}`.trim(),
        parentId: null,
        targetCreatedAt: null,
      };
    }
    case "group": {
      const row = await groupForReport(env, id);
      if (!row) throw missing();
      return {
        ownerId: row.ownerId,
        snippet: `${row.name} ${row.about}`.trim(),
        parentId: null,
        targetCreatedAt: row.createdAt,
      };
    }
    case "message": {
      if (!parent) throw missing();
      await chatFor(env, me, parent); // 404 unless the reporter is in this chat
      const row = await messageForReportOf(env, id, parent);
      if (!row) throw missing();
      return {
        ownerId: row.senderId,
        snippet: row.body || "[media]",
        parentId: parent,
        targetCreatedAt: row.createdAt,
      };
    }
  }
}

export async function report(env: Env, me: string, input: ReportInput): Promise<void> {
  const target = await findTarget(env, me, input);
  if (target.ownerId === me) throw ApiError.conflict("report.self");
  await env.MODERATION.report({ ...input, reporterId: me, ...target });
}

/** Takes a reported thing down (for the AI, or the super admin's emergency action). */
async function removeContent(env: Env, by: string, kind: string, targetId: string, parentId: string | null) {
  switch (kind) {
    case "post":
      await deletePost(env, photoStore(env), by, targetId, true).catch(ignoreGone);
      break;
    case "comment":
      if (parentId) await deleteComment(env, by, parentId, targetId, true).catch(ignoreGone);
      break;
    case "listing":
      await adminCloseListing(env, targetId);
      break;
    case "group":
      await adminRemoveGroup(env, targetId);
      break;
    case "message":
      // Media stays in private storage for evidence; it is no longer listed in the thread.
      await adminReplaceMessage(env, targetId, REMOVED_MESSAGE);
      break;
    case "person":
      // A profile is never removed: its bio is cleared (ADR 0067). The account gets the ladder step.
      await adminClearBio(env, targetId);
      break;
    default:
      throw ApiError.notFound("Unknown kind");
  }
}

/** The super admin takes the reported thing down (emergency), then every open report about it closes. */
export async function removeReported(
  env: Env,
  admin: string,
  kind: string,
  targetId: string,
  parentId: string | null,
) {
  await removeContent(env, admin, kind, targetId, parentId);
  await env.MODERATION.closeReports(kind, targetId, "removed", admin);
}

/** Already deleted by its owner: closing the reports is still right. */
function ignoreGone(error: unknown) {
  if (!(error instanceof ApiError && error.status === 404)) throw error;
}

/** Who the AI acts as, in "resolved by". */
export const AI_MODERATOR = "ai";
/** Things the AI decides per run: the cron runs every 5 minutes, so up to ~5,700 a day. */
const CHECKS_PER_RUN = 20;
const APPEALS_PER_RUN = 10;
const DAY_MS = 86_400_000;

/**
 * Brings back what the AI took down by mistake, where Revo can (ADR 0067). Safe to run twice.
 * Groups are not in the search index, so a restored group needs no search update.
 */
export async function restoreReported(env: Env, kind: string, targetId: string) {
  // Deleted posts and comments are gone, and a removed message keeps only "removed".
  if (kind === "listing") await adminReopenListing(env, targetId);
  if (kind === "group") await adminRestoreGroup(env, targetId);
}

/** Reporters with accounts younger than this don't count for the spam rules (ADR 0067). */
const TRUSTED_REPORTER_DAYS = 7;

const ageInDays = (createdAt: string) => Math.floor((Date.now() - Date.parse(createdAt)) / DAY_MS);

/**
 * What the moderation Worker can't see itself: the owners' account age and protection, and which
 * reporters are new accounts (they don't count).
 */
async function accountFacts(env: Env, ids: string[]) {
  const accounts = await accountAgesByIds(env, ids);
  return {
    owner: (id: string) => {
      const account = accounts.get(id);
      return {
        ageDays: account ? ageInDays(account.created_at) : null,
        // The super admin's content is never taken down by the AI (ADR 0048).
        protected: account ? isSuperAdmin(env, { id, email: account.email }) : false,
      };
    },
    untrusted: (ids: string[]) =>
      ids.filter((id) => {
        const account = accounts.get(id);
        return !account || ageInDays(account.created_at) < TRUSTED_REPORTER_DAYS;
      }),
  };
}

const logError = (message: string, error: unknown, kind?: string) =>
  console.error(JSON.stringify({ level: "error", message, kind, error: String(error) }));

/**
 * The AI decides every open report and answers appeals (ADR 0067): no admin queue. For each
 * reported thing the moderation Worker decides; the API takes the content down when told to,
 * then the Worker writes the decision with its strike or suspension, and the owner is told (never
 * who reported). One failure doesn't stop the others; a failed one is decided again next run.
 * Stops between items at `deadline` (ms). Throws at the end when every item failed, so the cron
 * shows the run as failed.
 */
export async function checkReported(
  env: Env,
  deadline?: number,
): Promise<{ removed: number; decided: number; appeals: number }> {
  const late = () => deadline !== undefined && Date.now() >= deadline;
  const pending = await env.MODERATION.reportsToDecide(CHECKS_PER_RUN);
  const facts = await accountFacts(env, [
    ...pending.map((p) => p.ownerId),
    ...pending.flatMap((p) => p.reporterIds),
  ]);
  let removed = 0;
  let decided = 0;
  let failed = 0;
  let tried = 0;
  for (const item of pending) {
    if (late()) break;
    tried++;
    try {
      const plan = await env.MODERATION.planReport(
        item.kind,
        item.targetId,
        facts.owner(item.ownerId),
        facts.untrusted(item.reporterIds),
      );
      if (!plan) continue;
      if (plan.content === "remove")
        await removeContent(env, AI_MODERATOR, plan.kind, plan.targetId, plan.parentId);
      const { applied } = await env.MODERATION.applyReport(plan);
      if (!applied) continue;
      decided++;
      if (plan.content === "remove") removed++;
      if (plan.content === "remove" || plan.account !== "none")
        await env.ALERTS.notify([plan.ownerId], {
          kind: "moderation",
          url: "/settings/standing",
          extra: plan.outcome,
        }).catch((error) => logError("Moderation notice failed", error));
    } catch (error) {
      failed++;
      logError("AI report decision failed", error, item.kind);
    }
  }
  const appeals = late() ? 0 : await answerAppeals(env, APPEALS_PER_RUN, deadline);
  if (tried > 0 && failed === tried) throw new Error(`AI report check: all ${failed} decisions failed`);
  return { removed, decided, appeals };
}

/** Brings content back; a failure is logged, the rest goes on. */
async function restoreAll(env: Env, items: { kind: string; targetId: string }[]) {
  for (const r of items)
    await restoreReported(env, r.kind, r.targetId).catch((error) =>
      logError("Restore failed", error, r.kind),
    );
}

/**
 * The AI answers open appeals (one account's, when given), brings content back and tells the
 * person. Appeals it hands to the super admin stay open; the person hears when they are answered.
 */
export async function answerAppeals(env: Env, limit: number, deadline?: number, accountId?: string) {
  const answers = await env.MODERATION.answerAppeals(limit, deadline, accountId);
  for (const answer of answers) {
    await restoreAll(env, answer.restore);
    if (answer.answer === "human") continue;
    await env.ALERTS.notify([answer.accountId], {
      kind: "appeal",
      url: "/settings/standing",
      extra: answer.answer === "accept" ? "accepted" : "rejected",
    }).catch((error) => logError("Appeal notice failed", error));
  }
  return answers.length;
}

const APPEAL_ERRORS = {
  open: "appeal.open",
  wait: "appeal.wait",
  notSuspended: "appeal.notSuspended",
  notAppealable: "appeal.notAppealable",
} as const;

/**
 * Sends an appeal: against a running suspension, or about one decision (a strike or a warning).
 * One open at a time, a day's wait after a rejection. The AI answers it right away, in the background.
 */
export async function appeal(
  env: Env,
  me: string,
  input: { text: string; decisionId?: string },
  wait: (work: Promise<unknown>) => void,
): Promise<void> {
  const result = await env.MODERATION.appeal(me, input.text, input.decisionId ?? null);
  if (result !== "ok") throw ApiError.conflict(APPEAL_ERRORS[result]);
  wait(answerAppeals(env, 1, undefined, me).catch((error) => logError("AI appeal failed", error)));
}

/** My own decisions and standing (ADR 0067). */
export function myStanding(env: Env, me: string) {
  return env.MODERATION.standing(me);
}

/** The person's latest appeal, if any. */
export function myAppeal(env: Env, me: string) {
  return env.MODERATION.myAppeal(me);
}
