import type { ReportInput } from "@revo/contracts";
import type { Env } from "../../env";
import { isSuperAdmin } from "../admin/roles";
import { ApiError } from "../../lib/errors";
import { photoStore } from "../../lib/photos";
import { canReadGroup } from "../groups/service";
import { deleteComment, deletePost } from "../posts/service";
import { chatFor } from "../chats/service";
import { adminCloseListing } from "../market/service";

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
      const row = await env.POSTS_DB.prepare(
        "SELECT author_id, body, group_id FROM posts WHERE id = ? AND deleted_at IS NULL",
      )
        .bind(id)
        .first<{ author_id: string; body: string; group_id: string | null }>();
      if (!row || (row.group_id && !(await canReadGroup(env, me, row.group_id)))) throw missing();
      return { ownerId: row.author_id, snippet: row.body, parentId: null };
    }
    case "comment": {
      if (!parent) throw missing();
      const row = await env.POSTS_DB.prepare(
        `SELECT c.author_id, c.body, p.group_id FROM comments c JOIN posts p ON p.id = c.post_id
          WHERE c.id = ? AND c.post_id = ? AND c.deleted_at IS NULL AND p.deleted_at IS NULL`,
      )
        .bind(id, parent)
        .first<{ author_id: string; body: string; group_id: string | null }>();
      if (!row || (row.group_id && !(await canReadGroup(env, me, row.group_id)))) throw missing();
      return { ownerId: row.author_id, snippet: row.body, parentId: parent };
    }
    case "listing": {
      const row = await env.MARKET_DB.prepare("SELECT seller_id, title FROM listings WHERE id = ?")
        .bind(id)
        .first<{ seller_id: string; title: string }>();
      if (!row) throw missing();
      return { ownerId: row.seller_id, snippet: row.title, parentId: null };
    }
    case "person": {
      const row = await env.PEOPLE_DB.prepare("SELECT display_name, username, bio FROM profiles WHERE id = ?")
        .bind(id)
        .first<{ display_name: string; username: string; bio: string | null }>();
      if (!row) throw missing();
      return {
        ownerId: id,
        snippet: `${row.display_name} @${row.username} ${row.bio ?? ""}`.trim(),
        parentId: null,
      };
    }
    case "group": {
      const row = await env.GROUPS_DB.prepare(
        "SELECT owner_id, name, about FROM groups WHERE id = ? AND deleted_at IS NULL",
      )
        .bind(id)
        .first<{ owner_id: string; name: string; about: string }>();
      if (!row) throw missing();
      return { ownerId: row.owner_id, snippet: `${row.name} ${row.about}`.trim(), parentId: null };
    }
    case "message": {
      if (!parent) throw missing();
      await chatFor(env, me, parent); // 404 unless the reporter is in this chat
      const row = await env.CHATS_DB.prepare(
        "SELECT sender_id, body FROM chat_messages WHERE id = ? AND chat_id = ?",
      )
        .bind(id, parent)
        .first<{ sender_id: string; body: string }>();
      if (!row) throw missing();
      return { ownerId: row.sender_id, snippet: row.body || "[media]", parentId: parent };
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
      await env.GROUPS_DB.prepare("UPDATE groups SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL")
        .bind(new Date().toISOString(), targetId)
        .run();
      break;
    case "message":
      // Media stays in private storage for evidence; it is no longer listed in the thread.
      await env.CHATS_DB.prepare("UPDATE chat_messages SET body = ?, media = '[]' WHERE id = ?")
        .bind(REMOVED_MESSAGE, targetId)
        .run();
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
      const owner = await env.AUTH_DB.prepare("SELECT email FROM accounts WHERE id = ?")
        .bind(d.ownerId)
        .first<{ email: string }>();
      if (owner && isSuperAdmin(env, { id: d.ownerId, email: owner.email })) continue;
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
