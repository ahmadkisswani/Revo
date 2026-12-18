import type { Env } from "../../env";
import type { RevoEvent } from "../../events";
import { applyUserRegistered } from "./service";

/** The people module's part of the queue consumer. */
export async function handlePeopleEvent(env: Env, event: RevoEvent): Promise<void> {
  switch (event.type) {
    case "user.registered":
      await applyUserRegistered(env, event);
      return;
  }
}
