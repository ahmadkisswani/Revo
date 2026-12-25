/**
 * What other modules may ask the chats module (ADR 0053): a module reads only its own database,
 * so others call these instead of querying chats themselves.
 */
import type { Env } from "../../env";
import { messageForReport, openChatPartnerRows, replaceMessageRow } from "./repository";
import { personalChatRows } from "./repository";

/** The other person of each open chat of `me`, newest first (the notes row shows them). */
export function openChatPartnerIds(env: Env, me: string): Promise<string[]> {
  return openChatPartnerRows(env, me);
}

// ---------------------------------------------------------------- reports (ADR 0056)

/** A message of a chat someone reports: its sender and text (null if there is none). */
export async function messageForReportOf(env: Env, id: string, chatId: string) {
  const row = await messageForReport(env, id, chatId);
  return row && { senderId: row.sender_id, body: row.body, createdAt: row.created_at };
}

/** An admin takes a message down: its text becomes `body` and its media leaves the thread (kept in storage for evidence). */
export function adminReplaceMessage(env: Env, id: string, body: string): Promise<void> {
  return replaceMessageRow(env, id, body);
}

/** The chat messages someone sent, for "download my data" (ADR 0057). */
export async function personalChatsData(env: Env, me: string) {
  return { chatMessages: await personalChatRows(env, me) };
}
