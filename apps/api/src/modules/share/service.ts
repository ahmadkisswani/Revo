/**
 * Sharing a post or Market listing (ADR 0040, 0051): to people's chats and into groups, in one
 * call, and the list of people and groups the share sheet offers. All the rules live here; the
 * route only reads the input, checks the note's words and sends notifications.
 */
import type { ShareInput, ShareResult, ShareTargets } from "@revo/contracts";
import type { Caller, Env } from "../../env";
import { ApiError } from "../../lib/errors";
import { listChats, shareTo } from "../chats/service";
import { sameCarOwners } from "../garage/public";
import { assertCanPost, groupsICanPostIn, groupVisibility } from "../groups/service";
import { listingFor } from "../market/service";
import { avatarUrls, blockedSet, listFollows, searchPeople } from "../people/service";
import { getPost } from "../posts/service";
import { alreadySharedInto, createSharedPost, sharedPostsSince } from "../posts/shared";

/** Shares into groups one person may make in an hour, so groups aren't flooded. */
export const GROUP_SHARES_PER_HOUR = 20;
/** People the sheet shows before you search. */
const SHEET_PEOPLE = 24;

/**
 * The group a post must stay in, if it's in a private group; null otherwise. The sharer must be
 * able to see what they share (404 otherwise).
 */
async function keptInGroup(env: Env, me: string, kind: "post" | "listing", id: string) {
  if (kind === "listing") {
    // With a block between me and the seller (either way), the listing looks missing (ADR 0063).
    await listingFor(env, me, id);
    return null;
  }
  const post = await getPost(env, id, me);
  if (!post.groupId) return null;
  return (await groupVisibility(env, post.groupId)) === "private" ? post.groupId : null;
}

export interface ShareOutcome {
  result: ShareResult;
  /** Chats that got it, for the route's live signals and notifications. */
  chats: { to: string; chatId: string; requested: boolean }[];
  /** post.created events to relay for the new group posts. */
  events: string[];
}

/**
 * Shares to each person (in the chat with them) and into each group (as a group post with a
 * card). One bad target never fails the others: it is returned in `failed`.
 * Groups: you must be an active, unmuted member; a post from a private group stays in it; the same
 * thing isn't posted twice into one group; and at most GROUP_SHARES_PER_HOUR an hour.
 */
export async function share(
  env: Env,
  caller: Caller,
  input: ShareInput,
  note: string,
): Promise<ShareOutcome> {
  const me = caller.accountId;
  const onlyGroup = await keptInGroup(env, me, input.kind, input.id);
  const people = [...new Set(input.to ?? [])];

  let chats: ShareOutcome["chats"] = [];
  let failedPeople: string[] = [];
  if (onlyGroup) failedPeople = people;
  else if (people.length > 0) {
    const out = await shareTo(env, me, input.kind, input.id, people, note);
    chats = out.sent;
    failedPeople = out.failed;
  }
  const result: ShareResult = { sent: chats.map((c) => c.to), failed: failedPeople };

  const events: string[] = [];
  if (input.groups) {
    const sent: string[] = [];
    const failed: string[] = [];
    let used = input.groups.length
      ? await sharedPostsSince(env, me, new Date(Date.now() - 3_600_000).toISOString())
      : 0;
    for (const groupId of [...new Set(input.groups)]) {
      try {
        if (onlyGroup && groupId !== onlyGroup) throw ApiError.forbidden("This post stays in its group");
        await assertCanPost(env, me, groupId);
        if (await alreadySharedInto(env, me, input.id, groupId))
          throw ApiError.conflict("Already shared here");
        if (used >= GROUP_SHARES_PER_HOUR) throw ApiError.forbidden("Too many shares");
        const made = await createSharedPost(env, caller, groupId, { kind: input.kind, id: input.id }, note);
        used += 1;
        events.push(made.eventId);
        sent.push(groupId);
      } catch {
        failed.push(groupId);
      }
    }
    result.groups = { sent, failed };
  }
  return { result, chats, events };
}

/**
 * Who the share sheet offers. Without words: people you chat with, then people you follow; with
 * words (2+ letters): people whose name or username starts with them, and your groups whose name
 * has them. People who drive the same car as you are marked and come first. Groups: only ones you
 * may post in. Something in a private group can only go back into that group, so no people.
 */
export async function shareTargets(
  env: Env,
  me: string,
  options: { q?: string; kind?: "post" | "listing"; id?: string },
): Promise<ShareTargets> {
  const q = (options.q ?? "").trim().slice(0, 40);
  const words = q.length >= 2 ? q : "";
  const onlyGroup = options.kind && options.id ? await keptInGroup(env, me, options.kind, options.id) : null;

  const groups = (await groupsICanPostIn(env, me, words || undefined)).filter(
    (g) => !onlyGroup || g.id === onlyGroup,
  );
  if (onlyGroup) return { people: [], groups, onlyGroup };

  const blocked = await blockedSet(env, me);
  const found = new Map<string, string>();
  const add = (id: string, name: string) => {
    if (id !== me && !blocked.has(id) && !found.has(id)) found.set(id, name);
  };
  if (words) {
    for (const p of await searchPeople(env, me, words)) add(p.id, p.displayName);
  } else {
    const [chats, following] = await Promise.all([
      listChats(env, me, "inbox"),
      listFollows(env, me, "following", me),
    ]);
    for (const c of chats) add(c.with.id, c.with.name);
    for (const p of following.items) add(p.id, p.displayName);
  }
  const ids = [...found.keys()].slice(0, SHEET_PEOPLE);
  const [avatars, sameCar] = await Promise.all([avatarUrls(env, ids), sameCarOwners(env, me, ids)]);
  const people = ids.map((id) => ({
    id,
    name: found.get(id)!,
    avatarUrl: avatars.get(id) ?? null,
    sameCar: sameCar.get(id) ?? null,
  }));
  // Same car first; otherwise the order above stays (stable sort).
  people.sort((a, b) => Number(!!b.sameCar) - Number(!!a.sameCar));
  return { people, groups, onlyGroup: null };
}
