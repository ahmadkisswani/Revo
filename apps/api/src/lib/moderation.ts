import type { Context } from "hono";
import type { AppEnv } from "../env";
import { callerOf } from "../middleware/session";
import { ApiError } from "./errors";

/**
 * Asks the moderation service (its own Worker, ADR 0016) before anything is published.
 * A problem means: not saved, and the person is told why and what happened to the account.
 */
export async function screen(c: Context<AppEnv>, ...texts: (string | null | undefined)[]): Promise<void> {
  const present = texts.filter((text): text is string => typeof text === "string" && text.trim() !== "");
  if (present.length === 0) return;
  const result = await c.env.MODERATION.check(callerOf(c).accountId, present);
  if (!result.ok) throw ApiError.contentBlocked(result.category, result.action, result.until);
}

/** Asks the moderation service about a voice note before it is saved (ADR 0035). */
export async function screenVoice(c: Context<AppEnv>, audio: ArrayBuffer): Promise<void> {
  const result = await c.env.MODERATION.checkVoice(callerOf(c).accountId, audio);
  if (!result.ok) throw ApiError.contentBlocked(result.category, result.action, result.until);
}

/** Asks the moderation service about photos before they are saved (ADR 0016). */
export async function screenPhotos(
  c: Context<AppEnv>,
  photos: { bytes: ArrayBuffer; type: string }[],
): Promise<void> {
  if (photos.length === 0) return;
  const result = await c.env.MODERATION.checkPhotos(callerOf(c).accountId, photos);
  if (!result.ok) throw ApiError.contentBlocked(result.category, result.action, result.until);
}
