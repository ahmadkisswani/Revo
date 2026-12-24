import type { Suggestion, SuggestionReason } from "@revo/contracts";
import type { Env } from "../../env";
import { sharedCache } from "../../lib/edge-cache";
import { garageMakes, ownersOfMakes } from "../garage/public";
import { peopleByIds } from "./service";

type Wait = (work: Promise<unknown>) => void;
interface Pick {
  id: string;
  score: number;
  reason: SuggestionReason;
}

/** Candidates are worked out at most every 10 minutes per person; who you follow is checked every time. */
const LIST_SECONDS = 10 * 60;

async function candidates(env: Env, me: string): Promise<Pick[]> {
  const db = env.PEOPLE_DB;
  const [friends, popular, tasteIds, makes, interests] = await Promise.all([
    // People followed by the (up to 200 newest) people I follow, most shared first.
    db
      .prepare(
        `SELECT f2.followee_id AS id, COUNT(*) AS n, MIN(f1.followee_id) AS via
           FROM (SELECT followee_id FROM follows WHERE follower_id = ?1 ORDER BY created_at DESC LIMIT 200) f1
           JOIN follows f2 ON f2.follower_id = f1.followee_id
          WHERE f2.followee_id != ?1
          GROUP BY f2.followee_id ORDER BY n DESC LIMIT 30`,
      )
      .bind(me)
      .all<{ id: string; n: number; via: string }>()
      .then((r) => r.results),
    db
      .prepare(
        "SELECT id FROM profiles WHERE id != ? AND hidden_at IS NULL ORDER BY followers_count DESC, created_at DESC LIMIT 30",
      )
      .bind(me)
      .all<{ id: string }>()
      .then((r) => r.results.map((row) => row.id)),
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
  // The whole list goes in as one JSON value: the database takes at most 100 values per query,
  // and the list can be longer than that.
  const pickedIds = JSON.stringify(ids);
  const { results } = await env.PEOPLE_DB.prepare(
    `WITH picked(id) AS (SELECT value FROM json_each(?2))
     SELECT followee_id AS id FROM follows WHERE follower_id = ?1 AND followee_id IN picked
     UNION SELECT blocked_id FROM blocks WHERE blocker_id = ?1 AND blocked_id IN picked
     UNION SELECT blocker_id FROM blocks WHERE blocked_id = ?1 AND blocker_id IN picked
     UNION SELECT person_id FROM suggestion_hides WHERE account_id = ?1 AND person_id IN picked`,
  )
    .bind(me, pickedIds)
    .all<{ id: string }>();
  const hidden = new Set(results.map((row) => row.id));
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
  await env.PEOPLE_DB.prepare(
    "INSERT INTO suggestion_hides (account_id, person_id, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING",
  )
    .bind(me, personId, new Date().toISOString())
    .run();
}
