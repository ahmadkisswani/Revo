import type { Env } from "../../env";
import { carTags } from "../garage/public";
import { postFacts } from "../posts/service";

/** How much each action says about someone's taste (ADR 0023). */
export const WEIGHTS = { comment: 4, like: 3, follow: 3, open: 1.5 } as const;

/** Time on screen: nothing under 2 seconds, then 1 to 2 (2 at 12 seconds or more); +1.5 if opened. */
export function viewWeight(ms: number, opened = false): number {
  const looked = ms >= 2000 ? 1 + Math.min(ms / 10_000, 1) : 0;
  return looked + (opened ? WEIGHTS.open : 0);
}

/**
 * Teaches the search service what someone enjoyed: these posts, with their car as interest
 * tags. Their own posts and posts that are gone are skipped.
 */
export async function learnPosts(env: Env, accountId: string, items: { postId: string; weight: number }[]) {
  const facts = await postFacts(
    env,
    items.map((item) => item.postId),
  );
  const kept = items.filter(
    (item) => item.weight > 0 && facts.has(item.postId) && facts.get(item.postId)!.authorId !== accountId,
  );
  if (kept.length === 0) return;
  const tags = await carTags(
    env,
    kept.flatMap((item) => facts.get(item.postId)!.carId ?? []),
  );
  await env.SEARCH.learn(
    accountId,
    kept.map((item) => {
      const carId = facts.get(item.postId)!.carId;
      return { kind: "post", id: item.postId, weight: item.weight, tags: (carId && tags.get(carId)) || [] };
    }),
  );
}

/** Teaches the search service that someone followed a person. */
export async function learnFollow(env: Env, accountId: string, personId: string) {
  await env.SEARCH.learn(accountId, [{ kind: "person", id: personId, weight: WEIGHTS.follow, tags: [] }]);
}
