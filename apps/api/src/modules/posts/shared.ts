/**
 * Shared posts (ADR 0051): a group post that carries a post or Market listing as a card. The card
 * is checked with each reader's own rights, so a deleted, hidden, blocked or private-group original
 * shows as "not available".
 */
import type { PostCreated } from "../../events";
import type { SharedRef } from "@revo/contracts";
import type { Caller, Env } from "../../env";
import { newId } from "../../lib/crypto";
import { nowIso } from "../../lib/time";
import { canReadGroup } from "../groups/service";
import { getListing } from "../market/service";
import { blockedSet } from "../people/service";
import { topicsOf } from "./explore";
import { hasSharedInto, livePostsFor, saveSharedPost, sharesSince } from "./repository";

type Kind = "post" | "listing";

/** Whether this person already has a live share of this thing in this group. */
export function alreadySharedInto(env: Env, me: string, sharedId: string, groupId: string) {
  return hasSharedInto(env, me, sharedId, groupId);
}

/** How many shared posts this person made since a time (for the share limit). */
export function sharedPostsSince(env: Env, me: string, since: string) {
  return sharesSince(env, me, since);
}

/** Saves a group post that carries a shared post or listing; the caller checked the rules first. */
export async function createSharedPost(
  env: Env,
  caller: Caller,
  groupId: string,
  shared: { kind: Kind; id: string },
  note: string,
): Promise<{ postId: string; eventId: string }> {
  const now = nowIso();
  const postId = newId();
  // The same event as any group post, so nothing new reaches members (no new notifications).
  const event: PostCreated = {
    id: newId(),
    type: "post.created",
    version: 1,
    occurredAt: now,
    data: { postId, authorId: caller.accountId, kind: "post", carId: null, photoCount: 0 },
  };
  await saveSharedPost(
    env,
    {
      id: postId,
      authorId: caller.accountId,
      authorName: caller.displayName,
      body: note || null,
      groupId,
      sharedKind: shared.kind,
      sharedId: shared.id,
      at: now,
      topics: topicsOf(note || null, null),
    },
    event,
  );
  return { postId, eventId: event.id };
}

/**
 * The card for each row that shares something, checked for the reader `me`: a fixed number of
 * queries for posts, plus one group check per distinct group, one look-up per listing and one
 * block look-up when there are listings.
 */
export async function sharedRefs(
  env: Env,
  me: string,
  rows: { id: string; shared_kind?: string | null; shared_id?: string | null }[],
): Promise<Map<string, SharedRef>> {
  const out = new Map<string, SharedRef>();
  const sharing = rows.filter((row) => row.shared_kind && row.shared_id) as {
    id: string;
    shared_kind: Kind;
    shared_id: string;
  }[];
  if (sharing.length === 0) return out;

  const postIds = [...new Set(sharing.filter((r) => r.shared_kind === "post").map((r) => r.shared_id))];
  const listingIds = [...new Set(sharing.filter((r) => r.shared_kind === "listing").map((r) => r.shared_id))];
  const [live, found, blocked] = await Promise.all([
    livePostsFor(env, me, postIds),
    Promise.all(
      listingIds.map((id) =>
        getListing(env, id).then(
          (listing) => ({ id, seller: listing.seller.id }),
          () => null,
        ),
      ),
    ),
    listingIds.length ? blockedSet(env, me) : new Set<string>(),
  ]);
  // A listing whose seller has a block with the reader (either way) shows as unavailable (ADR 0063).
  const listings = found.flatMap((l) => (l && !blocked.has(l.seller) ? [l.id] : []));
  const groups = [...new Set(live.flatMap((p) => (p.group_id ? [p.group_id] : [])))];
  const readable = new Set(
    (await Promise.all(groups.map(async (g) => ((await canReadGroup(env, me, g)) ? g : null)))).filter(
      Boolean,
    ),
  );
  const visible = new Set([
    ...live.filter((p) => !p.group_id || readable.has(p.group_id)).map((p) => p.id),
    ...listings.filter(Boolean),
  ]);
  for (const row of sharing)
    out.set(row.id, {
      kind: row.shared_kind,
      id: row.shared_id,
      url: row.shared_kind === "post" ? `/posts/${row.shared_id}` : `/market/${row.shared_id}`,
      available: visible.has(row.shared_id),
    });
  return out;
}
