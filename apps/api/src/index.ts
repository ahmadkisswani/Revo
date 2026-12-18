import { app } from "./app";
import type { Env } from "./env";
import type { RevoEvent } from "./events";
import { relayAllOutboxes } from "./lib/outbox";
import { handlePeopleEvent } from "./modules/people/consumer";
import { signal } from "./modules/live/hub";
import { handleFollowEvent, handlePostsEvent } from "./modules/posts/consumer";

/** The alerts service saves the alerts; whoever got one is told at once over the live connection. */
async function alert(env: Env, event: Parameters<Env["ALERTS"]["apply"]>[0]): Promise<void> {
  const recipients = await env.ALERTS.apply(event);
  await Promise.all([...new Set(recipients)].map((id) => signal(env, id, { type: "alert" })));
}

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
      await alert(env, event);
      return;
    case "post.liked":
    case "comment.added":
      await alert(env, event);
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
