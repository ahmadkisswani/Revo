import { checkGif } from "../../lib/gifs";
import {
  commentInput,
  MAX_PHOTO_BYTES,
  MAX_POST_PHOTOS,
  pinInput,
  answerInput,
  postInput,
  updateCommentInput,
  updatePostInput,
  normalizeTag,
  exploreQuery,
  IDEMPOTENCY_HEADER,
  idempotencyInput,
} from "@revo/contracts";
import { explorePage, exploreTopics } from "./explore";
import { forYou } from "./foryou";
import { Hono, type Context } from "hono";
import type { AppEnv } from "../../env";
import { ApiError } from "../../lib/errors";
import { relayOutbox, relaySoon } from "../../lib/outbox";
import { checkPhoto, photoStore, type PhotoType } from "../../lib/photos";
import { screen, screenPhotos } from "../../lib/moderation";
import { parseBody, parseValue } from "../../lib/validation";
import { rateLimit } from "../../middleware/rate-limit";
import { callerOf, requireCaller } from "../../middleware/session";
import {
  postsByIds,
  addComment,
  createPost,
  deleteComment,
  editComment,
  pinComment,
  setCommentLike,
  deletePost,
  feed,
  getPost,
  listComments,
  postsBy,
  setLike,
  updatePost,
  markAnswer,
  questions,
  postsWithTag,
  trendingTags,
  savedPosts,
  setSaved,
  repeatedPost,
} from "./service";

/** Room for four full-size photos plus the text fields. */
const MAX_POST_REQUEST_BYTES = MAX_POST_PHOTOS * MAX_PHOTO_BYTES + 64 * 1024;

/**
 * A new post arrives as a multipart form (fields `body`, `carId`, files `photos`), so words and
 * photos are saved in one go. Text-only posts may also be sent as JSON.
 */
async function readNewPost(request: Request) {
  if ((request.headers.get("content-type") ?? "").includes("application/json")) {
    return { input: await parseBody(request, postInput), files: [] };
  }
  if (Number(request.headers.get("content-length") ?? 0) > MAX_POST_REQUEST_BYTES) {
    throw ApiError.validation({ photos: "photo.tooBig" });
  }
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    throw ApiError.validation({ body: "body.invalid" });
  }
  const text = (name: string) => {
    const value = form.get(name);
    return typeof value === "string" ? value : undefined;
  };
  const input = parseValue(
    {
      body: text("body"),
      carId: text("carId"),
      groupId: text("groupId"),
      question: text("question") === "1" ? true : undefined,
      topic: text("topic") || undefined,
    },
    postInput,
  );
  const uploads = form.getAll("photos").filter((value): value is File => typeof value !== "string");
  if (uploads.length > MAX_POST_PHOTOS) throw ApiError.validation({ photos: "post.photos.full" });
  const files: { bytes: ArrayBuffer; type: PhotoType }[] = [];
  for (const upload of uploads) files.push(checkPhoto(await upload.arrayBuffer(), "photos"));
  return { input, files };
}

export const postsRoutes = new Hono<AppEnv>()
  .use(requireCaller)
  .get("/feed", async (c) => {
    const me = callerOf(c).accountId;
    const cursor = c.req.query("cursor") || undefined;
    const limit = Number(c.req.query("limit")) || undefined;
    const scope = c.req.query("scope");
    if (scope === "foryou") {
      return c.json(await forYou(c.env, me, (work) => c.executionCtx.waitUntil(work), cursor, limit));
    }
    return c.json(await feed(c.env, me, cursor, scope === "following" ? "following" : "everyone", limit));
  })
  .get("/people/:accountId", async (c) =>
    c.json(
      await postsBy(
        c.env,
        c.req.param("accountId"),
        callerOf(c).accountId,
        c.req.query("cursor") || undefined,
        Number(c.req.query("limit")) || undefined,
      ),
    ),
  )
  .post("/", rateLimit("WRITE_LIMITER", "post"), async (c) => {
    // A retry of a post already made answers with that post (ADR 0078), before any screening.
    const { idempotencyKey } = parseValue(
      { idempotencyKey: c.req.header(IDEMPOTENCY_HEADER) || undefined },
      idempotencyInput,
    );
    const earlier = await repeatedPost(c.env, callerOf(c), idempotencyKey);
    if (earlier) return c.json(earlier, 201);
    const { input, files } = await readNewPost(c.req.raw);
    await screen(c, "post", input.body, input.topic);
    await screenPhotos(c, "post", files);
    if (input.question && input.groupId) throw ApiError.validation({ question: "post.question.group" });
    const { post, eventId } = await createPost(
      c.env,
      photoStore(c.env),
      callerOf(c),
      input,
      files,
      idempotencyKey,
    );
    if (eventId) c.executionCtx.waitUntil(relayOutbox(c.env, "POSTS_DB", [eventId]).catch(() => undefined));
    return c.json(post, 201);
  })
  // Hashtags (ADR 0038). Before /:id, so "tags" isn't read as a post id.
  .get("/tags", async (c) => c.json({ tags: await trendingTags(c.env, Number(c.req.query("limit")) || 10) }))
  .get("/tags/:tag", async (c) => {
    const tag = normalizeTag(c.req.param("tag").replace(/^#/, ""));
    if (!tag) throw ApiError.validation({ tag: "tag.invalid" });
    return c.json(
      await postsWithTag(
        c.env,
        callerOf(c).accountId,
        tag,
        c.req.query("cursor") || undefined,
        Number(c.req.query("limit")) || undefined,
      ),
    );
  })
  // Explore (ADR 0050): popular photo posts by topic. Before /:id, so "explore" isn't a post id.
  .get("/explore/topics", (c) => c.json({ topics: exploreTopics() }))
  .get("/explore", async (c) => {
    const given = Object.fromEntries(Object.entries(c.req.query()).filter(([, value]) => value !== ""));
    const query = parseValue(given, exploreQuery);
    return c.json(await explorePage(c.env, callerOf(c).accountId, query));
  })
  // Saved posts (bookmarks), private to me. Before /:id, so "saved" isn't read as a post id.
  .get("/saved", async (c) =>
    c.json(
      await savedPosts(
        c.env,
        callerOf(c).accountId,
        c.req.query("cursor") || undefined,
        Number(c.req.query("limit")) || undefined,
      ),
    ),
  )
  .put("/:id/save", rateLimit("WRITE_LIMITER", "save"), async (c) =>
    c.json(await setSaved(c.env, callerOf(c).accountId, c.req.param("id"), true)),
  )
  .delete("/:id/save", rateLimit("WRITE_LIMITER", "save"), async (c) =>
    c.json(await setSaved(c.env, callerOf(c).accountId, c.req.param("id"), false)),
  )
  // Ask the community (ADR 0033). Before /:id, so "questions" isn't read as a post id.
  .get("/questions", async (c) =>
    c.json(
      await questions(c.env, callerOf(c).accountId, {
        cursor: c.req.query("cursor") || undefined,
        unanswered: c.req.query("filter") === "unanswered",
        topic: (c.req.query("topic") ?? "").trim().slice(0, 40) || undefined,
      }),
    ),
  )
  .put("/:id/answer", rateLimit("WRITE_LIMITER", "post"), async (c) => {
    const { commentId } = await parseBody(c.req.raw, answerInput);
    const me = callerOf(c);
    const postId = c.req.param("id");
    const answerer = await markAnswer(c.env, me.accountId, postId, commentId);
    if (answerer)
      c.executionCtx.waitUntil(
        c.env.ALERTS.notify([answerer], {
          kind: "best_answer",
          actor: me.displayName,
          url: `/posts/${postId}`,
        }),
      );
    return c.body(null, 204);
  })
  .get("/:id", async (c) => c.json(await getPost(c.env, c.req.param("id"), callerOf(c).accountId)))
  // "More like this": posts with the closest meaning (ADR 0017).
  .get("/:id/similar", async (c) => {
    const hits = await c.env.SEARCH.similar("post", c.req.param("id"), 6);
    return c.json(
      await postsByIds(
        c.env,
        hits.map((hit) => hit.id),
        callerOf(c).accountId,
      ),
    );
  })
  .patch("/:id", rateLimit("WRITE_LIMITER", "post"), async (c) => {
    const { body } = await parseBody(c.req.raw, updatePostInput);
    await screen(c, "post", body);
    const post = await updatePost(c.env, callerOf(c).accountId, c.req.param("id"), body);
    relaySoon(c, "POSTS_DB");
    return c.json(post);
  })
  .delete("/:id", rateLimit("WRITE_LIMITER", "post"), async (c) => {
    await deletePost(c.env, photoStore(c.env), callerOf(c).accountId, c.req.param("id"));
    relaySoon(c, "POSTS_DB");
    return c.body(null, 204);
  })
  .put("/:id/like", rateLimit("WRITE_LIMITER", "like"), async (c) => like(c, true))
  .delete("/:id/like", rateLimit("WRITE_LIMITER", "like"), async (c) => like(c, false))
  .get("/:id/comments", async (c) =>
    c.json(
      await listComments(c.env, callerOf(c).accountId, c.req.param("id"), c.req.query("cursor") || undefined),
    ),
  )
  .post("/:id/comments", rateLimit("WRITE_LIMITER", "comment"), async (c) => {
    const input = await parseBody(c.req.raw, commentInput);
    await screen(c, "comment", input.body);
    // A GIF is checked with GIPHY (id and rating) before it is kept (ADR 0034).
    const gif = input.gif ? await checkGif(c.env, input.gif) : null;
    if (input.gif && !gif) throw ApiError.validation({ gif: "gif.unavailable" });
    const { comment, eventId } = await addComment(c.env, callerOf(c), c.req.param("id"), input, gif);
    sendSoon(c, eventId);
    return c.json(comment, 201);
  })
  .patch("/:id/comments/:commentId", rateLimit("WRITE_LIMITER", "comment"), async (c) => {
    const { body } = await parseBody(c.req.raw, updateCommentInput);
    await screen(c, "comment", body);
    return c.json(
      await editComment(c.env, callerOf(c).accountId, c.req.param("id"), c.req.param("commentId"), body),
    );
  })
  .put("/:id/comments/:commentId/like", rateLimit("WRITE_LIMITER", "like"), async (c) =>
    c.json(
      await setCommentLike(c.env, callerOf(c).accountId, c.req.param("id"), c.req.param("commentId"), true),
    ),
  )
  .delete("/:id/comments/:commentId/like", rateLimit("WRITE_LIMITER", "like"), async (c) =>
    c.json(
      await setCommentLike(c.env, callerOf(c).accountId, c.req.param("id"), c.req.param("commentId"), false),
    ),
  )
  .put("/:id/pin", rateLimit("WRITE_LIMITER", "post"), async (c) => {
    const { commentId } = await parseBody(c.req.raw, pinInput);
    await pinComment(c.env, callerOf(c).accountId, c.req.param("id"), commentId);
    return c.body(null, 204);
  })
  .delete("/:id/comments/:commentId", rateLimit("WRITE_LIMITER", "comment"), async (c) => {
    await deleteComment(c.env, callerOf(c).accountId, c.req.param("id"), c.req.param("commentId"));
    return c.body(null, 204);
  });

/** Sends a fresh event right away; the cron relay is the safety net if this fails. */
function sendSoon(c: Context<AppEnv>, eventId: string | undefined) {
  if (eventId) c.executionCtx.waitUntil(relayOutbox(c.env, "POSTS_DB", [eventId]).catch(() => undefined));
}

async function like(c: Context<AppEnv>, liked: boolean) {
  const { state, eventId } = await setLike(c.env, callerOf(c), c.req.param("id")!, liked);
  sendSoon(c, eventId);
  return c.json(state);
}
