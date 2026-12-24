import type { ReportInput } from "@revo/contracts";
import type { Env } from "../../env";
import { isSuperAdmin } from "../admin/roles";
import { ApiError } from "../../lib/errors";
import { photoStore } from "../../lib/photos";
import { accountEmail } from "../auth/public";
import { adminReplaceMessage, messageForReportOf } from "../chats/public";
import { chatFor } from "../chats/service";
import { adminRemoveGroup, groupForReport } from "../groups/public";
import { canReadGroup } from "../groups/service";
import { listingForReportOf } from "../market/public";
import { adminCloseListing } from "../market/service";
import { profileForReportOf } from "../people/public";
import { commentForReport, postForReport } from "../posts/public";
import { deleteComment, deletePost } from "../posts/service";

/** Marks a chat message an admin took down (the thread shows "Message removed"). */
export const REMOVED_MESSAGE = "[removed]";

interface Target {
  ownerId: string;
  snippet: string;
  parentId: string | null;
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
      return { ownerId: row.authorId, snippet: row.body || "[media]", parentId: null };
    }
    case "comment": {
      if (!parent) throw missing();
      const row = await commentForReport(env, id, parent);
      if (!row || (row.groupId && !(await canReadGroup(env, me, row.groupId)))) throw missing();
      return { ownerId: row.authorId, snippet: row.body || "[media]", parentId: parent };
    }
    case "listing": {
      const row = await listingForReportOf(env, id);
      if (!row) throw missing();
      return { ownerId: row.sellerId, snippet: row.title, parentId: null };
    }
    case "person": {
      const row = await profileForReportOf(env, id);
      if (!row) throw missing();
      return {
        ownerId: id,
        snippet: `${row.displayName} @${row.username} ${row.bio ?? ""}`.trim(),
        parentId: null,
      };
    }
    case "group": {
      const row = await groupForReport(env, id);
      if (!row) throw missing();
      return { ownerId: row.ownerId, snippet: `${row.name} ${row.about}`.trim(), parentId: null };
    }
    case "message": {
      if (!parent) throw missing();
      await chatFor(env, me, parent); // 404 unless the reporter is in this chat
      const row = await messageForReportOf(env, id, parent);
      if (!row) throw missing();
      return { ownerId: row.senderId, snippet: row.body || "[media]", parentId: parent };
    }
  }
}

export async function report(env: Env, me: string, input: ReportInput): Promise<void> {
  const target = await findTarget(env, me, input);
  if (target.ownerId === me) throw ApiError.conflict("report.self");
  await env.MODERATION.report({ ...input, reporterId: me, ...target });
}

/** An admin takes the reported thing down, then every open report about it closes. */
export async function removeReported(
  env: Env,
  admin: string,
  kind: string,
  targetId: string,
  parentId: string | null,
) {
  switch (kind) {
    case "post":
      await deletePost(env, photoStore(env), admin, targetId, true).catch(ignoreGone);
      break;
    case "comment":
      if (parentId) await deleteComment(env, admin, parentId, targetId, true).catch(ignoreGone);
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
      throw ApiError.conflict("Suspend the person instead");
    default:
      throw ApiError.notFound("Unknown kind");
  }
  await env.MODERATION.closeReports(kind, targetId, "removed", admin);
}

/** Already deleted by its owner: closing the reports is still right. */
function ignoreGone(error: unknown) {
  if (!(error instanceof ApiError && error.status === 404)) throw error;
}

/** Who the AI acts as, in "resolved by". */
export const AI_MODERATOR = "ai";
/** Things the AI reads per run: the cron runs every 5 minutes, so up to ~5,700 a day. */
const CHECKS_PER_RUN = 20;

/**
 * The AI reads open reports and takes down what it is sure about (ADR 0046); the rest waits
 * for an admin with the AI's note. One failure doesn't stop the others.
 */
export async function checkReported(env: Env): Promise<{ removed: number }> {
  const decisions = await env.MODERATION.checkReports(CHECKS_PER_RUN);
  let removed = 0;
  for (const d of decisions) {
    try {
      // The super admin's content is never taken down by the AI (ADR 0048); it stays flagged.
      const email = await accountEmail(env, d.ownerId);
      if (email !== null && isSuperAdmin(env, { id: d.ownerId, email })) continue;
      await removeReported(env, AI_MODERATOR, d.kind, d.targetId, d.parentId);
      await env.MODERATION.aiRemoved({
        kind: d.kind,
        targetId: d.targetId,
        ownerId: d.ownerId,
        category: d.category,
        snippet: d.snippet,
        flags: d.flags,
      });
      removed++;
    } catch (error) {
      console.error(
        JSON.stringify({
          level: "error",
          message: "AI report removal failed",
          kind: d.kind,
          error: String(error),
        }),
      );
    }
  }
  return { removed };
}

/** Only a suspended person may appeal (ADR 0031); checked before the text is read. */
export async function assertCanAppeal(env: Env, me: string): Promise<void> {
  if (!(await env.MODERATION.suspendedUntil(me))) throw ApiError.conflict("appeal.notSuspended");
}

/** Sends the appeal; one open appeal at a time. */
export async function appeal(env: Env, me: string, text: string): Promise<void> {
  if ((await env.MODERATION.appeal(me, text)) === "open") throw ApiError.conflict("appeal.open");
}

/** The person's latest appeal, if any. */
export function myAppeal(env: Env, me: string) {
  return env.MODERATION.myAppeal(me);
}
