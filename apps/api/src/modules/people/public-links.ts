/**
 * Public links (ADR 0073): whether people who are not signed in may open someone's shared posts,
 * listings and profile. Off until the person says yes (Jordan PDPL: a new purpose needs clear,
 * recorded consent), so every answer is saved with its time and the version of the text.
 */
import { PUBLIC_LINKS_VERSION, type PublicLinksSetting, type PublicPerson } from "@revo/contracts";
import type { Env } from "../../env";
import { nowIso } from "../../lib/time";
import {
  profileShown,
  publicLinksRow,
  publicProfileRow,
  savePublicLinksRow,
  type PublicLinksRow,
} from "./repository";

const toSetting = (row: PublicLinksRow | null, profileReady = false): PublicLinksSetting =>
  row
    ? {
        // A yes given to older consent text no longer counts: ask again (ADR 0073).
        allowed: row.allowed === 1 && row.version >= PUBLIC_LINKS_VERSION,
        asked: row.version >= PUBLIC_LINKS_VERSION || row.allowed === 0,
        decidedAt: row.decided_at,
        version: row.version,
        askNow: profileReady && row.allowed === 1 && row.version < PUBLIC_LINKS_VERSION,
      }
    : { allowed: false, asked: false, decidedAt: null, version: null, askNow: profileReady };

/**
 * My answer, or "off, never asked". The sign-up answer is saved with the profile, in one
 * transaction, so with a profile and no answer the person really was never asked.
 */
export async function getPublicLinks(env: Env, me: string): Promise<PublicLinksSetting> {
  const row = await publicLinksRow(env, me);
  return toSetting(row, row ? true : await profileShown(env, me));
}

/** Saves my answer now, with the current version of the text. Turning it off works at once. */
export async function setPublicLinks(env: Env, me: string, allowed: boolean): Promise<PublicLinksSetting> {
  const row = { allowed: allowed ? 1 : 0, decided_at: nowIso(), version: PUBLIC_LINKS_VERSION };
  await savePublicLinksRow(env, me, row);
  return toSetting(row);
}

/**
 * The person a visitor may see by id or username: shown and allowing public links. Null for
 * every other case (missing, hidden, off), all alike.
 */
export async function publicPerson(env: Env, ref: string): Promise<PublicPerson | null> {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(ref)) return null;
  const row = await publicProfileRow(env, ref, PUBLIC_LINKS_VERSION);
  return (
    row && {
      id: row.id,
      username: row.username,
      displayName: row.display_name,
      avatarUrl: row.avatar_photo_id ? `/api/v1/photos/${row.avatar_photo_id}` : null,
    }
  );
}
