import type { Env } from "../../env";

/**
 * SQL for the posts module (repository layer). Only reads and writes rows: no rules here. The
 * service decides what to ask for (windows, weights, filters) and what the rows mean.
 */

/** Posts of people who blocked me or whom I blocked; `?` is the viewer, bound twice. */
const NOT_BLOCKED = `p.author_id NOT IN (
  SELECT blocked_id FROM blocks WHERE blocker_id = ? AND blocking = 1
  UNION SELECT blocker_id FROM blocks WHERE blocked_id = ? AND blocking = 1)`;

export interface ExploreRow {
  id: string;
  like_count: number;
  score: number;
  photo_id: string;
  photo_count: number;
}

export interface ExploreQueryArgs {
  viewer: string;
  /** Posts made in [since, asOf]; asOf stays the same for every page of one scroll. */
  since: string;
  asOf: string;
  /** Score = (base + likes × likeWeight + comments × commentWeight) / (age in hours + ageOffsetHours). */
  weights: { base: number; like: number; comment: number; ageOffsetHours: number };
  /** Only posts with one of these tags or containing one of these words (body or car title). */
  topic?: { tags: string[]; words: string[] };
  /** Keyset: rows strictly after this (score, id), in score DESC, id DESC order. */
  after?: { score: number; id: string };
  limit: number;
}

/**
 * Public posts with at least one photo, scored and ordered, one page. Uses idx_posts_feed for the
 * time window and idx_post_tags_tag for tags; the first photo and photo count are read for the
 * page's rows only.
 */
export async function exploreRows(env: Env, args: ExploreQueryArgs): Promise<ExploreRow[]> {
  const where = [
    "p.deleted_at IS NULL",
    "p.hidden_at IS NULL",
    "p.group_id IS NULL",
    "p.created_at >= ?",
    "p.created_at <= ?",
    "EXISTS (SELECT 1 FROM post_photos ph WHERE ph.post_id = p.id)",
    NOT_BLOCKED,
  ];
  const params: (string | number)[] = [args.since, args.asOf, args.viewer, args.viewer];
  if (args.topic) {
    where.push(`(p.id IN (SELECT post_id FROM post_tags WHERE tag IN (SELECT value FROM json_each(?)))
      OR EXISTS (SELECT 1 FROM json_each(?) w
                  WHERE p.body LIKE '%' || w.value || '%' OR p.car_title LIKE '%' || w.value || '%'))`);
    params.push(JSON.stringify(args.topic.tags), JSON.stringify(args.topic.words));
  }
  const { base, like, comment, ageOffsetHours } = args.weights;
  const after = args.after ? "WHERE r.score < ? OR (r.score = ? AND r.id < ?)" : "";
  const afterParams = args.after ? [args.after.score, args.after.score, args.after.id] : [];
  const { results } = await env.POSTS_DB.prepare(
    `WITH ranked AS (
       SELECT p.id, p.like_count,
              (? + p.like_count * ? + p.comment_count * ?) * 1.0
                / ((julianday(?) - julianday(p.created_at)) * 24.0 + ?) AS score
         FROM posts p
        WHERE ${where.join(" AND ")})
     SELECT r.id, r.like_count, r.score,
            (SELECT photo_id FROM post_photos WHERE post_id = r.id ORDER BY position LIMIT 1) AS photo_id,
            (SELECT COUNT(*) FROM post_photos WHERE post_id = r.id) AS photo_count
       FROM ranked r ${after}
      ORDER BY r.score DESC, r.id DESC
      LIMIT ?`,
  )
    .bind(base, like, comment, args.asOf, ageOffsetHours, ...params, ...afterParams, args.limit)
    .all<ExploreRow>();
  return results;
}
