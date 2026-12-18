import { app } from "./app";
import type { Env } from "./env";
import type { RevoEvent } from "./events";
import { relayAllOutboxes } from "./lib/outbox";
import { handlePeopleEvent } from "./modules/people/consumer";

/** Which module reacts to which event. Events nobody handles yet are acknowledged and dropped. */
async function dispatch(env: Env, event: RevoEvent): Promise<void> {
  switch (event.type) {
    case "user.registered":
      await handlePeopleEvent(env, event);
      return;
    case "car.added":
      // The feed will subscribe in sprint 4.
      return;
  }
}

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
