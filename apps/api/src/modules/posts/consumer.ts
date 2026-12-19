import type { Env } from "../../env";
import type { CarAdded, PersonBlocked, PersonFollowed } from "../../events";
import { relayOutbox } from "../../lib/outbox";
import { applyCarAdded, applyPersonBlocked, applyPersonFollowed } from "./service";

/** The posts module's part of the queue consumer. */
export async function handlePostsEvent(env: Env, event: CarAdded): Promise<void> {
  const createdId = await applyCarAdded(env, event);
  // Send post.created right away; if that fails, the cron relay sends it later.
  if (createdId) await relayOutbox(env, "POSTS_DB", [createdId]).catch(() => undefined);
}

export async function handleFollowEvent(env: Env, event: PersonFollowed): Promise<void> {
  await applyPersonFollowed(env, event);
}

export async function handleBlockEvent(env: Env, event: PersonBlocked): Promise<void> {
  await applyPersonBlocked(env, event);
}
