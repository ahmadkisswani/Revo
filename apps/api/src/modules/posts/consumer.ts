import type { Env } from "../../env";
import type { CarAdded } from "../../events";
import { relayOutbox } from "../../lib/outbox";
import { applyCarAdded } from "./service";

/** The posts module's part of the queue consumer. */
export async function handlePostsEvent(env: Env, event: CarAdded): Promise<void> {
  const createdId = await applyCarAdded(env, event);
  // Send post.created right away; if that fails, the cron relay sends it later.
  if (createdId) await relayOutbox(env, "POSTS_DB", [createdId]).catch(() => undefined);
}
