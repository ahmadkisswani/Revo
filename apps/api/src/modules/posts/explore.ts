import { EXPLORE_MAX_PAGE, type ExplorePage, type ExploreTopic } from "@revo/contracts";
import type { Env } from "../../env";
import { ApiError } from "../../lib/errors";
import { nowIso } from "../../lib/time";
import { ALL_TOPIC, EXPLORE_TOPICS, normalizeText, TEXT_FOLDS, type TopicRule } from "./explore-topics";
import { exploreRows } from "./repository";

/**
 * Explore (ADR 0050, tuned in ADR 0059): popular recent public posts with photos, for discovery.
 *
 * The rule: public posts (not in a group, not deleted or hidden, nobody blocked either way) with
 * at least one photo, not your own, from the last 14 days, best first by
 *   score = (1 + likes + 2 × comments) / (age in hours + 12) × (1.25 if you don't follow the author)
 * so engagement counts and older posts slowly fade. The +12 keeps a brand-new post from beating
 * a liked one just for being minutes old. People you follow stay in (a small app isn't empty),
 * but a stranger's post beats an equal one from someone you follow: a followed post needs 25%
 * more score to come first. When the last 14 days don't fill the first page, the scroll looks
 * back 30 days instead, and keeps that window for all its pages.
 */
export const EXPLORE_RULE = {
  windowDays: 14,
  fallbackWindowDays: 30,
  notFollowedBoost: 1.25,
  weights: { base: 1, like: 1, comment: 2, ageOffsetHours: 12 },
} as const;
const WINDOWS: number[] = [EXPLORE_RULE.windowDays, EXPLORE_RULE.fallbackWindowDays];
export const EXPLORE_PAGE_SIZE = 24;

const photoUrl = (photoId: string) => `/api/v1/photos/${photoId}`;

/** The chips, in order; "all" first. Labels in English and Arabic for every app. */
export const exploreTopics = (): ExploreTopic[] => EXPLORE_TOPICS.map(({ id, label }) => ({ id, label }));

/**
 * What a topic matches, as LIKE patterns over the folded text (see explore-topics.ts): words
 * anywhere, whole words with a space on each side (the text gets a space added at both ends).
 */
/**
 * A whole word, plus its form with "ال" ("the") in front when it is an Arabic word without it:
 * بنز also matches البنز, فحص also matches الفحص (Ahmad: "ال" is just "the").
 */
export function wholeWordForms(word: string): string[] {
  const folded = normalizeText(word);
  const arabic = /^[\u0600-\u06FF]/.test(folded);
  return arabic && !folded.startsWith("ال") ? [folded, `ال${folded}`] : [folded];
}

const topicMatch = (topic: TopicRule) => ({
  tags: topic.tags,
  patterns: [
    ...topic.words.map((word) => `%${normalizeText(word)}%`),
    ...topic.wholeWords.flatMap(wholeWordForms).map((word) => `% ${word} %`),
  ],
  folds: TEXT_FOLDS,
});

/**
 * A cursor holds the time the scroll started (asOf), the window in days it uses, and the last
 * (score, id) seen. Scores are
 * worked out at asOf on every page, so pages never repeat or skip, and posts made after the
 * first page wait for the next pull-to-refresh.
 */
interface ExploreCursor {
  asOf: string;
  score: number;
  id: string;
  windowDays: number;
}
const encode = (cursor: ExploreCursor) =>
  btoa(JSON.stringify([cursor.asOf, cursor.score, cursor.id, cursor.windowDays]));
function decode(raw: string): ExploreCursor {
  try {
    // Cursors from before ADR 0059 have no window: they used 14 days.
    const [asOf, score, id, windowDays = EXPLORE_RULE.windowDays] = JSON.parse(atob(raw)) as unknown[];
    if (
      typeof asOf === "string" &&
      !Number.isNaN(Date.parse(asOf)) &&
      typeof score === "number" &&
      typeof id === "string" &&
      typeof windowDays === "number" &&
      WINDOWS.includes(windowDays)
    )
      return { asOf, score, id, windowDays };
  } catch {
    // falls through
  }
  throw ApiError.validation({ cursor: "explore.cursor" });
}

export async function explorePage(
  env: Env,
  me: string,
  /** `now` is for tests; the API always uses the current time. */
  options: { topic?: string; cursor?: string; limit?: number; now?: Date },
): Promise<ExplorePage> {
  const topicId = options.topic ?? ALL_TOPIC;
  const topic = EXPLORE_TOPICS.find((t) => t.id === topicId);
  if (!topic) throw ApiError.validation({ topic: "explore.topic" });
  const after = options.cursor ? decode(options.cursor) : undefined;
  const asOf = after?.asOf ?? (options.now ? options.now.toISOString() : nowIso());
  const size = Math.min(EXPLORE_MAX_PAGE, Math.max(1, Math.floor(options.limit ?? EXPLORE_PAGE_SIZE)));
  const query = (windowDays: number) =>
    exploreRows(env, {
      viewer: me,
      asOf,
      since: new Date(Date.parse(asOf) - windowDays * 86_400_000).toISOString(),
      weights: EXPLORE_RULE.weights,
      notFollowedBoost: EXPLORE_RULE.notFollowedBoost,
      topic: topic.id === ALL_TOPIC ? undefined : topicMatch(topic),
      after: after && { score: after.score, id: after.id },
      limit: size + 1,
    });
  let windowDays = after?.windowDays ?? EXPLORE_RULE.windowDays;
  let rows = await query(windowDays);
  // A quiet app or topic: look further back rather than show a half-empty grid.
  if (!after && rows.length < size) {
    windowDays = EXPLORE_RULE.fallbackWindowDays;
    rows = await query(windowDays);
  }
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
    nextCursor:
      rows.length > size && last ? encode({ asOf, score: last.score, id: last.id, windowDays }) : null,
  };
}
