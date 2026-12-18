import { app } from "./app";
import type { Env } from "./env";
import type { RevoEvent } from "./events";
import { relayAllOutboxes } from "./lib/outbox";
import { handlePeopleEvent } from "./modules/people/consumer";
import { applyAlertEvent } from "./modules/alerts/service";
import { handleFollowEvent, handlePostsEvent } from "./modules/posts/consumer";

/** Which module reacts to which event. Events nobody handles yet are acknowledged and dropped. */
async function dispatch(env: Env, event: RevoEvent): Promise<void> {
  switch (event.type) {
    case "user.registered":
      await handlePeopleEvent(env, event);
      return;
    case "car.added":
      // An automatic "added a car to their garage" post.
      await handlePostsEvent(env, event);
      return;
    case "person.followed":
      // Both are idempotent, so a retry after a failure in the second one is safe.
      await handleFollowEvent(env, event);
      await applyAlertEvent(env, event);
      return;
    case "post.liked":
    case "comment.added":
      await applyAlertEvent(env, event);
      return;
    case "post.created":
      // The alerts module will subscribe in sprint 5.
      return;
  }
}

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

  async scheduled(_controller, env, ctx) {
    ctx.waitUntil(relayAllOutboxes(env));
  },
} satisfies ExportedHandler<Env, RevoEvent>;
