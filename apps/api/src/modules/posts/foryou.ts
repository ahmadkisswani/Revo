import { myGroupIds } from "../groups/service";
import type { PostPage } from "@revo/contracts";
import type { Env } from "../../env";
import { sharedCache } from "../../lib/edge-cache";
import { garageMakes } from "../garage/public";
import { rankForYou, type Candidate } from "./rank";
import { forYouCandidateRows, forYouPageRows, popularPostIds, seenPostIds } from "./repository";
import { feed, pageSize, toPosts } from "./service";

/** One scroll session's ranked list is kept this long, so its pages don't repeat or jump. */
const LIST_SECONDS = 15 * 60;
const MAX_LIST = 100;

type Wait = (work: Promise<unknown>) => void;
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();

/**
 * Popular posts of the last two weeks, the same for everyone, so it is worked out once every
 * 5 minutes (per data centre) instead of for each person. Reads at most the newest 1,000 posts.
 */
function popularIds(env: Env, wait: Wait): Promise<string[]> {
  return sharedCache(env, "foryou/v1/popular", 300, () => popularPostIds(env, daysAgo(14)), wait);
}

/**
 * The ranked post ids for someone's For you (ADR 0023): posts close to their taste, popular
 * posts of the last two weeks, posts about their garage's makes, and the newest posts. Never
 * their own, never blocked people's, never deleted ones or those of accounts waiting
 * for deletion.
 */
async function buildList(env: Env, me: string, wait: Wait): Promise<string[]> {
  // Group posts stay out (ADR 0030), except the newest from groups you're in (added below).
  const [matches, makes, popular, groups] = await Promise.all([
    env.SEARCH.forYou(me, 60).catch((error: unknown) => {
      console.error("for you taste failed", error);
      return [];
    }),
    garageMakes(env, me),
    popularIds(env, wait),
    myGroupIds(env, me),
  ]);
  const similarity = new Map(matches.map((m) => [m.id, m.score]));
  const picked = [...new Set([...matches.map((m) => m.id), ...popular])];
  // Posts about the makes in their garage come from the newest 500 only (cheap: no full scan),
  // and the newest posts from your groups (you're an active member, so you may read them).
  const found = await forYouCandidateRows(env, me, { picked, makes, groups });
  const garage = found.garage;
  const rows = [found.byId, found.garage, found.newest, found.groups].flat();
  if (rows.length === 0) return [];
  const garageIds = new Set(garage.map((row) => row.id));
  const ids = [...new Set(rows.map((row) => row.id))];
  const seenRows = await seenPostIds(env, me, ids);
  const seen = new Set(seenRows);
  const candidates: Candidate[] = rows.map((row) => ({
    id: row.id,
    similarity: similarity.get(row.id) ?? 0,
    createdAt: row.created_at,
    likes: row.like_count,
    comments: row.comment_count,
    garage: garageIds.has(row.id),
    seen: seen.has(row.id),
  }));
  return rankForYou(candidates, Date.now()).slice(0, MAX_LIST);
}

/** Splits a cursor into its mode, list id and the rest (which may itself contain dots). */
function readCursor(cursor: string | undefined): { mode: string; listId: string; rest: string } {
  const [mode = "", listId = "", ...rest] = (cursor ?? "").split(".");
  return { mode, listId: listId || Date.now().toString(36), rest: rest.join(".") };
}

/**
 * A page of For you. Cursors: `fy.<list>.<offset>` inside the ranked list, then
 * `ch.<list>.<newest-posts cursor>` once the list is used up, skipping posts already shown.
 */
export async function forYou(
  env: Env,
  me: string,
  wait: Wait,
  cursor?: string,
  limit?: number,
): Promise<PostPage> {
  const size = pageSize(limit);
  const { mode, listId, rest } = readCursor(cursor);
  const list = await sharedCache(
    env,
    `foryou/v1/${me}/${listId}`,
    LIST_SECONDS,
    () => buildList(env, me, wait),
    wait,
  );

  if (mode === "ch" || list.length === 0) {
    // Newest posts after the list; ones the list already showed are skipped.
    const shown = new Set(list);
    const page = await feed(env, me, rest || undefined, "everyone", size);
    return {
      items: page.items.filter((item) => !shown.has(item.id) && item.author.id !== me),
      nextCursor: page.nextCursor ? `ch.${listId}.${page.nextCursor}` : null,
    };
  }

  const offset = mode === "fy" ? Math.max(0, Number(rest) || 0) : 0;
  const ids = list.slice(offset, offset + size);
  const next = offset + size < list.length ? `fy.${listId}.${offset + size}` : `ch.${listId}.`;
  if (ids.length === 0) return { items: [], nextCursor: `ch.${listId}.` };
  const results = await forYouPageRows(env, me, ids, await myGroupIds(env, me));
  const byId = new Map(results.map((row) => [row.id, row]));
  const rows = ids.flatMap((id) => byId.get(id) ?? []);
  return { items: await toPosts(env, rows, me), nextCursor: next };
}
