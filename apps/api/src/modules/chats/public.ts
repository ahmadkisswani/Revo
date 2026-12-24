/**
 * What other modules may ask the chats module (ADR 0053): a module reads only its own database,
 * so others call these instead of querying chats themselves.
 */
import type { Env } from "../../env";
import { openChatPartnerRows } from "./repository";
import { personalChatRows } from "./repository";

/** The other person of each open chat of `me`, newest first (the notes row shows them). */
export function openChatPartnerIds(env: Env, me: string): Promise<string[]> {
  return openChatPartnerRows(env, me);
}

/** The chat messages someone sent, for "download my data" (ADR 0057). */
export async function personalChatsData(env: Env, me: string) {
  return { chatMessages: await personalChatRows(env, me) };
}
