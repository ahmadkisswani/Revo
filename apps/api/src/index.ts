import { checkReported } from "./modules/reports/service";
import { app } from "./app";
import type { Env } from "./env";
import type { RevoEvent } from "./events";
import { CRON_BUDGET_MS, runInTurn, type CronJob } from "./lib/cron";
import { relayAllOutboxes } from "./lib/outbox";
import { handlePeopleEvent } from "./modules/people/consumer";
import { signal } from "./modules/live/hub";
import { handleBlockEvent, handleFollowEvent, handlePostsEvent } from "./modules/posts/consumer";
import { backfillSearch, reindex } from "./modules/search/indexer";
import { refillPostTopics } from "./modules/posts/explore";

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

import { isNightlyRun, runRetention } from "./lib/retention";
import { purgeDueAccounts } from "./modules/auth/purge";

export { LiveHub } from "./modules/live/hub";

export default {
  fetch: app.fetch,

  /** Each message is acknowledged on its own, so one bad event does not hold back the batch. */
  async queue(batch, env) {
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
   * together they overloaded D1 (ADR 0064). Events first, as people wait for those.
   */
  async scheduled(controller, env, ctx) {
    const nightly = isNightlyRun(controller.scheduledTime);
    const jobs: CronJob[] = [
      { name: "outbox relay", run: () => relayAllOutboxes(env) },
      // The AI reads new reports and takes down what it is sure about (ADR 0046).
      { name: "AI report check", run: () => checkReported(env) },
      // Gives older posts their Explore topics, a few at a time (ADR 0060).
      {
        name: "post topics refill",
        run: (deadline: number) => refillPostTopics(env, Math.max(0, deadline - Date.now())),
      },
      // Keeps the databases small: removes data nobody needs any more (ADR 0028).
      ...(nightly ? [{ name: "retention", run: () => runRetention(env) }] : []),
      // Accounts whose 30-day wait is over are deleted for good (ADR 0043).
      ...(nightly ? [{ name: "account purge", run: () => purgeDueAccounts(env) }] : []),
      // Fills the search index from what already exists, then gives vectors to what waits.
      { name: "search backfill", run: (deadline: number) => backfillSearch(env, { deadline }) },
    ];
    ctx.waitUntil(runInTurn(jobs, { budgetMs: CRON_BUDGET_MS }));
  },
} satisfies ExportedHandler<Env, RevoEvent>;
