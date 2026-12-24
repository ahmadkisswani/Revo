import { EXPLORE_MAX_PAGE, type ExplorePage, type ExploreTopic } from "@revo/contracts";
import type { Env } from "../../env";
import { ApiError } from "../../lib/errors";
import { nowIso } from "../../lib/time";
import { ALL_TOPIC, EXPLORE_TOPICS } from "./explore-topics";
import { exploreRows } from "./repository";

/**
 * Explore (ADR 0050): popular recent public posts with photos, beyond the people you follow.
 *
 * The rule: public posts (not in a group, not deleted or hidden, nobody blocked either way) with
 * at least one photo, from the last 14 days, best first by
 *   score = (1 + likes + 2 × comments) / (age in hours + 12)
 * so engagement counts and older posts slowly fade. The +12 keeps a brand-new post from beating
 * a liked one just for being minutes old.
 */
export const EXPLORE_RULE = {
  windowDays: 14,
  weights: { base: 1, like: 1, comment: 2, ageOffsetHours: 12 },
} as const;
export const EXPLORE_PAGE_SIZE = 24;

const photoUrl = (photoId: string) => `/api/v1/photos/${photoId}`;

/** The chips, in order; "all" first. Labels in English and Arabic for every app. */
export const exploreTopics = (): ExploreTopic[] => EXPLORE_TOPICS.map(({ id, label }) => ({ id, label }));

/**
 * A cursor holds the time the scroll started (asOf) and the last (score, id) seen. Scores are
 * worked out at asOf on every page, so pages never repeat or skip, and posts made after the
 * first page wait for the next pull-to-refresh.
 */
interface ExploreCursor {
  asOf: string;
  score: number;
  id: string;
}
const encode = (cursor: ExploreCursor) => btoa(JSON.stringify([cursor.asOf, cursor.score, cursor.id]));
function decode(raw: string): ExploreCursor {
  try {
    const [asOf, score, id] = JSON.parse(atob(raw)) as unknown[];
    if (
      typeof asOf === "string" &&
      !Number.isNaN(Date.parse(asOf)) &&
      typeof score === "number" &&
      typeof id === "string"
    )
      return { asOf, score, id };
  } catch {
    // falls through
  }
  throw ApiError.validation({ cursor: "explore.cursor" });
}

export async function explorePage(
  env: Env,
  me: string,
  options: { topic?: string; cursor?: string; limit?: number },
): Promise<ExplorePage> {
  const topicId = options.topic ?? ALL_TOPIC;
  const topic = EXPLORE_TOPICS.find((t) => t.id === topicId);
  if (!topic) throw ApiError.validation({ topic: "explore.topic" });
  const after = options.cursor ? decode(options.cursor) : undefined;
  const asOf = after?.asOf ?? nowIso();
  const size = Math.min(EXPLORE_MAX_PAGE, Math.max(1, Math.floor(options.limit ?? EXPLORE_PAGE_SIZE)));
  const rows = await exploreRows(env, {
    viewer: me,
    asOf,
    since: new Date(Date.parse(asOf) - EXPLORE_RULE.windowDays * 86_400_000).toISOString(),
    weights: EXPLORE_RULE.weights,
    topic: topic.id === ALL_TOPIC ? undefined : { tags: topic.tags, words: topic.words },
    after: after && { score: after.score, id: after.id },
    limit: size + 1,
  });
  const page = rows.slice(0, size);
  const last = page.at(-1);
  return {
    ...(options.cursor ? {} : { topics: exploreTopics() }),
    items: page.map((row) => ({
      postId: row.id,
      photoUrl: photoUrl(row.photo_id),
      photoCount: row.photo_count,
      likeCount: row.like_count,
    })),
    nextCursor: rows.length > size && last ? encode({ asOf, score: last.score, id: last.id }) : null,
  };
}
