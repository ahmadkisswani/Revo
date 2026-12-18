import { app } from "./app";
import type { Env } from "./env";
import type { RevoEvent } from "./events";
import { relayOutbox } from "./modules/auth/outbox";
import { handlePeopleEvent } from "./modules/people/consumer";

export default {
  fetch: app.fetch,

  /** Each message is acknowledged on its own, so one bad event does not hold back the batch. */
  async queue(batch, env) {
    for (const message of batch.messages) {
      try {
        await handlePeopleEvent(env, message.body);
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
    ctx.waitUntil(relayOutbox(env));
  },
} satisfies ExportedHandler<Env, RevoEvent>;
