import type { Env } from "../../env";
import { personalAnalyticsData } from "../../lib/analytics";
import { personalAccountData } from "../auth/public";
import { personalChatsData } from "../chats/public";
import { personalGarageData } from "../garage/public";
import { personalGroupsData } from "../groups/public";
import { personalMarketData } from "../market/public";
import { personalPostsData } from "../posts/public";
import { personalDataRows } from "./repository";

/**
 * "Download my data" (ADR 0042): everything Revo keeps about one person, as one JSON file, only to
 * that person. Secrets never leave: password hashes, session token hashes, passkey keys and
 * challenges are dropped by name, whatever table they are in.
 */
const SECRET = /hash|secret|public_key|challenge|token/i;

type Row = Record<string, unknown>;
const clean = (rows: Row[]) =>
  rows.map((row) => Object.fromEntries(Object.entries(row).filter(([key]) => !SECRET.test(key))));

/** Each module gives its own part (ADR 0057); people only reads its own database. */
async function gather(env: Env, me: string) {
  const [auth, people, garage, posts, market, chats, groups, analytics] = await Promise.all([
    personalAccountData(env, me),
    personalDataRows(env, me),
    personalGarageData(env, me),
    personalPostsData(env, me),
    personalMarketData(env, me),
    personalChatsData(env, me),
    personalGroupsData(env, me),
    personalAnalyticsData(env, me),
  ]);
  return { ...auth, ...people, ...garage, ...posts, ...market, ...chats, ...groups, ...analytics };
}

export async function exportMyData(env: Env, me: string) {
  const rows = await gather(env, me);
  const {
    account,
    signInMethods,
    passkeys,
    sessions,
    profile,
    aboutYou,
    following,
    followers,
    blocked,
    publicLinks,
    cars,
    posts,
    comments,
    likes,
    listings,
    marketMessages,
    chatMessages,
    groupsOwned,
    groupMemberships,
    activeDays,
  } = Object.fromEntries(Object.entries(rows).map(([name, list]) => [name, clean(list)])) as typeof rows;
  return {
    about:
      "Everything Revo keeps about you, made on request. Messages you received and other people's posts aren't included: they belong to them.",
    exportedAt: new Date().toISOString(),
    account: account[0] ?? null,
    signInMethods,
    passkeys,
    sessions,
    profile: profile[0] ?? null,
    aboutYou: aboutYou[0] ?? null,
    following,
    followers,
    blocked,
    publicLinks: publicLinks[0] ?? null,
    cars,
    posts,
    comments,
    likes,
    listings,
    marketMessages,
    chatMessages,
    groupsOwned,
    groupMemberships,
    activeDays,
  };
}
