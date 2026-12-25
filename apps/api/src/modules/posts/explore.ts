import { EXPLORE_MAX_PAGE, extractTags, type ExplorePage, type ExploreTopic } from "@revo/contracts";
import type { Env } from "../../env";
import { ApiError } from "../../lib/errors";
import { nowIso } from "../../lib/time";
import {
  ALL_TOPIC,
  EXPLORE_TOPICS,
  normalizeText,
  TOPICS_VERSION,
  WHOLE_WORD_PREFIXES,
  type TopicRule,
} from "./explore-topics";
import { exploreRows, postsWithOldTopics, saveTopics } from "./repository";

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
 * A whole word in every form it matches: an Arabic word also with "ال" ("the") and with و / ب / ل
 * joined to the front (WHOLE_WORD_PREFIXES): فحص → الفحص, وفحص, بالفحص, للفحص (Ahmad: these are
 * the same word). A word already written with ال gets only the forms that join before ال.
 */
export function wholeWordForms(word: string): string[] {
  const folded = normalizeText(word);
  if (!/^[\u0600-\u06FF]/.test(folded)) return [folded];
  if (folded.startsWith("ال")) return WHOLE_WORD_PREFIXES.withThe.map((prefix) => prefix + folded.slice(2));
  return [...WHOLE_WORD_PREFIXES.bare, ...WHOLE_WORD_PREFIXES.withThe].map((prefix) => prefix + folded);
}

/**
 * A topic's words in matching form, built once: words anywhere, whole words in every form. The
 * TOPICS_VERSION guard test hashes these.
 */
export const TOPIC_MATCHERS = EXPLORE_TOPICS.filter((topic) => topic.id !== ALL_TOPIC).map(
  (topic: TopicRule) => ({
    id: topic.id,
    tags: new Set(topic.tags),
    words: topic.words.map(normalizeText),
    wholeWords: topic.wholeWords.flatMap(wholeWordForms).map((word) => ` ${word} `),
  }),
);

/** What is saved with a post for Explore (posts.topic_ids and posts.topics_version). */
export interface PostTopics {
  /** Topic ids with a space at both ends (" jdm mods "), or " " for none. */
  topicIds: string;
  version: number;
}

/**
 * The topics of a post with this text and car title (see explore-topics.ts): a hashtag in the
 * text, a word anywhere, or a whole word standing alone.
 */
export function topicsOf(body: string | null, carTitle: string | null): PostTopics {
  const text = ` ${normalizeText(`${body ?? ""} ${carTitle ?? ""}`)} `;
  const tags = extractTags(body);
  const ids = TOPIC_MATCHERS.filter(
    (topic) =>
      tags.some((tag) => topic.tags.has(tag)) ||
      topic.words.some((word) => text.includes(word)) ||
      topic.wholeWords.some((word) => text.includes(word)),
  ).map((topic) => topic.id);
  return { topicIds: ids.reduce((all, id) => `${all}${id} `, " "), version: TOPICS_VERSION };
}

/**
 * The refill works in small D1 batches, one after another, and stops after a few per cron run,
 * so it never loads the database much (ADR 0060): at most 1,000 posts every 5 minutes.
 */
export const TOPIC_REFILL = { batch: 50, maxBatches: 20 } as const;

/**
 * Gives topics to posts that have none yet (made before ADR 0060) or got them from older rules
 * (TOPICS_VERSION was raised), newest first, in small batches (TOPIC_REFILL) until `budgetMs`
 * is used up, the batch cap is reached or none are left. Only posts Explore can still show are
 * done (the last `fallbackWindowDays`): nothing else reads topic_ids (ADR 0060). Meant for the
 * 5-minute cron; until a post is done it still matches by its tags. It never writes over topics
 * an edit saved meanwhile, nor onto a deleted post. Returns how many posts it did.
 */
export async function refillPostTopics(
  env: Env,
  budgetMs: number,
  {
    batch = TOPIC_REFILL.batch,
    maxBatches = TOPIC_REFILL.maxBatches,
    now = new Date(),
  }: { batch?: number; maxBatches?: number; /** For tests. */ now?: Date } = {},
): Promise<number> {
  const until = Date.now() + budgetMs;
  const since = new Date(now.getTime() - EXPLORE_RULE.fallbackWindowDays * 86_400_000).toISOString();
  // Versions are 1, 2, 3, ...: the older ones are every number below TOPICS_VERSION.
  const olderVersions = Array.from({ length: TOPICS_VERSION - 1 }, (_, i) => i + 1);
  let done = 0;
  for (let round = 0; round < maxBatches && Date.now() < until; round++) {
    const rows = await postsWithOldTopics(env, { olderVersions, since, limit: batch });
    if (rows.length === 0) break;
    await saveTopics(
      env,
      rows.map((row) => ({ id: row.id, ...topicsOf(row.body, row.car_title) })),
    );
    done += rows.length;
    if (rows.length < batch) break;
  }
  return done;
}

/**
 * A cursor holds the time the scroll started (asOf), the window in days it uses, and the last
 * (score, id) seen. Scores are worked out at asOf on every page, so pages don't repeat or skip,
 * and posts made after the first page wait for the next pull-to-refresh. One rare exception: if
 * you follow or unfollow someone in the middle of a scroll, their posts' score changes (the
 * ×1.25 boost) between pages, so one of them can show twice or be skipped. Accepted (ADR 0060).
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
      topic: topic.id === ALL_TOPIC ? undefined : { id: topic.id, tags: topic.tags },
      after: after && { score: after.score, id: after.id },
      limit: size + 1,
    });
  let windowDays = after?.windowDays ?? EXPLORE_RULE.windowDays;
  let rows = await query(windowDays);
  // A quiet app or topic: look further back rather than show a half-empty grid. When 14 days
  // give exactly a full page, there is no fallback and no next page: the scroll ends there even
  // if older posts exist (ADR 0060).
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
