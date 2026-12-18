import type { Env } from "../../env";
import type { CarAdded, PersonFollowed } from "../../events";
import { relayOutbox } from "../../lib/outbox";
import { applyCarAdded, applyPersonFollowed } from "./service";

/** The posts module's part of the queue consumer. */
export async function handlePostsEvent(env: Env, event: CarAdded): Promise<void> {
  const createdId = await applyCarAdded(env, event);
  // Send post.created right away; if that fails, the cron relay sends it later.
  if (createdId) await relayOutbox(env, "POSTS_DB", [createdId]).catch(() => undefined);
}

export async function handleFollowEvent(env: Env, event: PersonFollowed): Promise<void> {
  await applyPersonFollowed(env, event);
}
