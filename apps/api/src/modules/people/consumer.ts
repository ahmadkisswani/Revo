import type { Env } from "../../env";
import type { UserRegistered } from "../../events";
import { applyUserRegistered } from "./service";

/** The people module's part of the queue consumer. */
export async function handlePeopleEvent(env: Env, event: UserRegistered): Promise<void> {
  await applyUserRegistered(env, event);
}
