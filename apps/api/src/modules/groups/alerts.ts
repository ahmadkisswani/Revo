/**
 * Telling people about group requests and invites (ADR 0032, 0035): in Alerts and on the phone;
 * the open app is told at once. Its own file, so the posts module's plain unit tests don't load
 * the live hub through groups/service.ts.
 */
import type { Group } from "@revo/contracts";
import type { Caller, Env } from "../../env";
import { signal } from "../live/hub";
import { groupNameOf, moderatorIdsOf } from "./repository";
import type { ModAction } from "./service";

/**
 * After a join: a request to a private group tells the owner and moderators. The person asking is the caller: their name comes from
 * the session, so it's there even before their profile has finished being created.
 */
export async function tellModeratorsIfAsked(env: Env, group: Group, asker: Caller): Promise<void> {
  if (group.me?.status !== "pending") return;
  const told = await env.ALERTS.groupAlert(await moderatorIdsOf(env, group.id), {
    kind: "group_request",
    actorId: asker.accountId,
    actorName: asker.displayName,
    groupId: group.id,
    groupName: group.name,
  });
  await Promise.all(told.map((id) => signal(env, id, { type: "alert" })));
}

/** After a moderation action: an invite tells the invited person. */
export async function tellAfterModeration(
  env: Env,
  groupId: string,
  by: Caller,
  target: string,
  action: ModAction,
): Promise<void> {
  if (action !== "invite") return;
  const told = await env.ALERTS.groupAlert([target], {
    kind: "group_invite",
    actorId: by.accountId,
    actorName: by.displayName,
    groupId,
    groupName: await groupNameOf(env, groupId),
  });
  await Promise.all(told.map((id) => signal(env, id, { type: "alert" })));
}
