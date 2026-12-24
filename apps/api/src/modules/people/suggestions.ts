import type { Suggestion, SuggestionReason } from "@revo/contracts";
import type { Env } from "../../env";
import { sharedCache } from "../../lib/edge-cache";
import { garageMakes, ownersOfMakes } from "../garage/public";
import { peopleByIds } from "./service";
import { friendsOfFriends, insertSuggestionHide, notSuggestableIds, popularIds } from "./repository";

type Wait = (work: Promise<unknown>) => void;
interface Pick {
  id: string;
  score: number;
  reason: SuggestionReason;
}

/** Candidates are worked out at most every 10 minutes per person; who you follow is checked every time. */
const LIST_SECONDS = 10 * 60;

async function candidates(env: Env, me: string): Promise<Pick[]> {
  const [friends, popular, tasteIds, makes, interests] = await Promise.all([
    friendsOfFriends(env, me),
    popularIds(env, me),
    env.SEARCH.peopleLike(me, 20).catch(() => [] as string[]),
    garageMakes(env, me),
    env.SEARCH.interests(me, 3).catch(() => [] as string[]),
  ]);
  const owners = await ownersOfMakes(env, [...makes, ...interests], 30);
  const viaNames = new Map(
    (await peopleByIds(env, [...new Set(friends.map((f) => f.via))])).map((p) => [p.id, p.displayName]),
  );

  const picks = new Map<string, Pick>();
  const add = (pick: Pick) => {
    const old = picks.get(pick.id);
    if (pick.id !== me && (!old || old.score < pick.score)) picks.set(pick.id, pick);
  };
  for (const f of friends) {
    add({
      id: f.id,
      score: 3 + Math.min(f.n, 10) / 10,
      reason: { kind: "friends", via: viaNames.get(f.via) ?? "", count: f.n },
    });
  }
  // The same car comes first: it's what Revo is about.
  owners.forEach((o, i) => add({ id: o.ownerId, score: 4.5 - i / 100, reason: { kind: "car", car: o.car } }));
  tasteIds.forEach((id, i) => add({ id, score: 2 - i / 100, reason: { kind: "taste" } }));
  popular.forEach((id, i) => add({ id, score: 1 - i / 100, reason: { kind: "popular" } }));
  return [...picks.values()].sort((a, b) => b.score - a.score).slice(0, 60);
}

/**
 * People to follow (ADR 0023): followed by people you follow, drive a make you own or like,
 * post things like what you enjoy, or popular. Never you, people you follow, or blocked people.
 */
export async function suggestions(env: Env, me: string, wait: Wait, limit = 10): Promise<Suggestion[]> {
  let list = await sharedCache(env, `suggestions/v1/${me}`, LIST_SECONDS, () => candidates(env, me), wait);
  // An empty list (a brand-new app, or just before profiles appear) is never trusted from cache.
  if (list.length === 0) list = await candidates(env, me);
  if (list.length === 0) return [];
  const ids = list.map((pick) => pick.id);
  const hidden = new Set(await notSuggestableIds(env, me, ids));
  const kept = list.filter((pick) => !hidden.has(pick.id)).slice(0, limit);
  const people = new Map(
    (
      await peopleByIds(
        env,
        kept.map((pick) => pick.id),
      )
    ).map((p) => [p.id, p]),
  );
  return kept.flatMap((pick) => {
    const person = people.get(pick.id);
    return person ? [{ ...person, reason: pick.reason }] : [];
  });
}

/** ✕ on a suggestion: never suggest that person to me again. */
export async function hideSuggestion(env: Env, me: string, personId: string): Promise<void> {
  await insertSuggestionHide(env, me, personId, new Date().toISOString());
}
