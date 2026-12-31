import { app } from "./app";
import type { Env } from "./env";
import type { RevoEvent } from "./events";
import { runCron } from "./cron-jobs";
import { isFailedEventsQueue, keepFailedEvents } from "./lib/health";
import { handlePeopleEvent } from "./modules/people/consumer";
import { signal } from "./modules/live/hub";
import { handleBlockEvent, handleFollowEvent, handlePostsEvent } from "./modules/posts/consumer";
import { reindex } from "./modules/search/indexer";
import { publicPageOf, servePublicPage } from "./modules/public/page";

/** The alerts service saves the alerts; whoever got one is told at once over the live connection. */
async function alert(env: Env, event: Parameters<Env["ALERTS"]["apply"]>[0]): Promise<void> {
  const recipients = await env.ALERTS.apply(event);
  // The post it is about, so an open post page reloads its likes and comments straight away.
  const postId = "postId" in event.data ? String(event.data.postId) : undefined;
  await Promise.all([...new Set(recipients)].map((id) => signal(env, id, { type: "alert", postId })));
}

/** Which module reacts to which event. Events nobody handles yet are acknowledged and dropped. */
async function dispatch(env: Env, event: RevoEvent): Promise<void> {
  switch (event.type) {
    case "user.registered":
      await handlePeopleEvent(env, event);
      // The new profile can be found by name.
      await reindex(env, "person", event.data.accountId);
      return;
    case "car.added":
      // An automatic "added a car to their garage" post.
      await handlePostsEvent(env, event);
      return;
    case "person.followed":
      // All idempotent enough, so a retry after a failure in a later one is safe.
      await handleFollowEvent(env, event);
      await alert(env, event);
      if (event.data.following) await learnFollow(env, event.data.followerId, event.data.followeeId);
      return;
    case "post.liked":
      await alert(env, event);
      await learnPosts(env, event.data.likerId, [{ postId: event.data.postId, weight: WEIGHTS.like }]);
      return;
    case "comment.added":
      await alert(env, event);
      await learnPosts(env, event.data.commenterId, [{ postId: event.data.postId, weight: WEIGHTS.comment }]);
      return;
    case "post.created":
      await reindex(env, "post", event.data.postId);
      return;
    case "person.blocked":
      await handleBlockEvent(env, event);
      return;
    case "search.changed":
      await reindex(env, event.data.kind, event.data.id);
      return;
  }
}

import { learnFollow, learnPosts, WEIGHTS } from "./modules/foryou/learn";

export { LiveHub } from "./modules/live/hub";

export default {
  /**
   * The API, plus the app's page for shared addresses (/posts/:id, /market/:id, /listings/:id,
   * /people/:id), which gets its link preview in the head (ADR 0073). Any other page the Worker
   * is asked for (such as /market/new) is the app as it is.
   */
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith("/api/")) return app.fetch(request, env, ctx);
    const page = request.method === "GET" ? publicPageOf(pathname) : null;
    return page ? servePublicPage(request, env, page) : env.ASSETS.fetch(request);
  },

  /** Each message is acknowledged on its own, so one bad event does not hold back the batch. */
  async queue(batch, env) {
    // Events that failed every retry are kept and emailed about, not handled again (ADR 0086).
    if (isFailedEventsQueue(batch.queue)) return keepFailedEvents(env, batch.messages);
    for (const message of batch.messages) {
      try {
        await dispatch(env, message.body);
        message.ack();
      } catch (error) {
        console.error(
          JSON.stringify({
            level: "error",
            eventId: message.body?.id,
            type: message.body?.type,
            error: String(error),
          }),
        );
        // Retried with back-off; after max_retries the message lands in the dead-letter queue.
        message.retry({ delaySeconds: Math.min(60, 2 ** message.attempts) });
      }
    }
  },

  /**
   * Every 5 minutes. The jobs run one after another inside a time budget, never all at once:
   * together they overloaded D1 (ADR 0064). The list and its order are in cron-jobs.ts.
   */
  async scheduled(controller, env, ctx) {
    // No platform retry: each job already gets one retry when D1 is busy, and a new run comes
    // in 5 minutes. A retry of the whole run would repeat the jobs that worked.
    controller.noRetry();
    // Rejects only after every job ran, so a failed job shows in Cron "Past Events".
    ctx.waitUntil(runCron(env, controller.scheduledTime));
  },
} satisfies ExportedHandler<Env, RevoEvent>;
