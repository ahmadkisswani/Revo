/**
 * Where the public module's data comes from (ADR 0073). It owns no database, so there is no SQL
 * here: every read goes through another module's public functions (ADR 0053), and suspensions
 * come from the moderation service. No rules here; the service decides what a visitor may see.
 */
import type { Env } from "../../env";
import { suspendedSafely } from "./safety";
import { carsOfOwner } from "../garage/public";
import { listingForVisitor } from "../market/public";
import { blockedBetween, publicPerson } from "../people/public";
import { postForVisitor, postsForVisitor } from "../posts/public";

export const visitorPost = postForVisitor;
export const visitorPosts = postsForVisitor;
export const visitorListing = listingForVisitor;
export const ownerCars = carsOfOwner;
/** A shown profile that allows public links (by id or username), or null. */
export const personAllowingLinks = publicPerson;
export const blockBetween = blockedBetween;

/** Whether the account is suspended or banned right now (true when moderation can't answer). */
export function isSuspended(env: Env, accountId: string): Promise<boolean> {
  return suspendedSafely(() => env.MODERATION.suspendedUntil(accountId));
}
