import type { ModerationPlace } from "@revo/contracts";
import type { Context } from "hono";
import type { AppEnv } from "../env";
import { callerOf } from "../middleware/session";
import { ApiError } from "./errors";
import { stripPhotoMetadata } from "./photo-metadata";

/**
 * Asks the moderation service (its own Worker, ADR 0016) before anything is published.
 * A problem means: not saved, and the person is told why and what happened to the account.
 * Every route where a person writes something others can read calls this first (the list is in
 * ADR 0066); `place` is kept on the strike.
 */
export async function screen(
  c: Context<AppEnv>,
  place: ModerationPlace,
  ...texts: (string | null | undefined)[]
): Promise<void> {
  const present = texts.filter((text): text is string => typeof text === "string" && text.trim() !== "");
  if (present.length === 0) return;
  const result = await c.env.MODERATION.check(callerOf(c).accountId, present, place);
  if (!result.ok) throw ApiError.contentBlocked(result.category, result.action, result.until);
}

/**
 * Before an account exists (the name typed at sign-up): the same rules, no strike, since there
 * is nobody to give it to. The person is told why and can pick another name.
 */
export async function screenNewName(c: Context<AppEnv>, name: string): Promise<void> {
  if (!name.trim()) return;
  const category = await c.env.MODERATION.checkOnly([name]);
  if (category) throw ApiError.contentBlocked(category, "blocked", null);
}

/** Asks the moderation service about a voice note before it is saved (ADR 0035). */
export async function screenVoice(
  c: Context<AppEnv>,
  place: ModerationPlace,
  audio: ArrayBuffer,
): Promise<void> {
  const result = await c.env.MODERATION.checkVoice(callerOf(c).accountId, audio, place);
  if (!result.ok) throw ApiError.contentBlocked(result.category, result.action, result.until);
}

/** Asks the moderation service about photos before they are saved (ADR 0016). */
export async function screenPhotos(
  c: Context<AppEnv>,
  place: ModerationPlace,
  photos: { bytes: ArrayBuffer; type: string }[],
): Promise<void> {
  if (photos.length === 0) return;
  // No hidden data (GPS place, camera) ever goes to the screening, even from a caller that did
  // not use checkPhoto. Cleaning twice changes nothing (ADR 0076).
  const clean = photos.map((photo) => ({ ...photo, bytes: stripPhotoMetadata(photo.bytes, photo.type) }));
  const result = await c.env.MODERATION.checkPhotos(callerOf(c).accountId, clean, place);
  if (!result.ok) throw ApiError.contentBlocked(result.category, result.action, result.until);
}
