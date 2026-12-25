import type { Env } from "./env";
import { CRON_BUDGET_MS, runInTurn, type CronJob, type CronResult } from "./lib/cron";
import { relayAllOutboxes } from "./lib/outbox";
import { isNightlyRun, runRetention } from "./lib/retention";
import { purgeDueAccounts } from "./modules/auth/purge";
import { refillPostTopics } from "./modules/posts/explore";
import { checkReported } from "./modules/reports/service";
import { backfillSearch } from "./modules/search/indexer";

/** The topics refill may use at most this much of a run, so later jobs keep their time. */
export const TOPICS_REFILL_MAX_MS = 60_000;

/** How long the topics refill may take: a minute, or less if the run has less time left. */
export const refillTime = (deadline: number, now = Date.now()) =>
  Math.max(0, Math.min(TOPICS_REFILL_MAX_MS, deadline - now));

/**
 * Account purge runs on every run of hour 02 UTC (12 runs of up to 5 accounts), so it keeps up
 * when many accounts are due. When none are, it is one read on a small index.
 */
export const isPurgeRun = (scheduledTime: number) => new Date(scheduledTime).getUTCHours() === 2;

/**
 * The 5-minute cron's jobs, in the order they run (ADR 0064). Events first, as people wait for
 * those. Retention (the nightly run only) and the account purge (hour 02) come right after, so a
 * slow AI check or refill never uses up their time.
 */
export function cronJobs(env: Env, scheduledTime: number): CronJob[] {
  return [
    { name: "outbox relay", run: () => relayAllOutboxes(env) },
    // Keeps the databases small: removes data nobody needs any more (ADR 0028).
    ...(isNightlyRun(scheduledTime) ? [{ name: "retention", run: () => runRetention(env) }] : []),
    // Accounts whose 30-day wait is over are deleted for good (ADR 0043).
    ...(isPurgeRun(scheduledTime)
      ? [{ name: "account purge", run: (deadline: number) => purgeDueAccounts(env, undefined, deadline) }]
      : []),
    // The AI reads new reports and takes down what it is sure about (ADR 0046). The deadline is
    // passed now; the reports module stops between reports once it takes it (agreed signature
    // `checkReported(env, deadline?)`), and until then simply ignores it.
    // Not retried: a strike is written before the check is saved, so a retry after an error in
    // between could give a second strike for one report. The next run picks it up instead.
    {
      name: "AI report check",
      retry: false,
      run: (deadline: number) => checkReportedUntil(env, deadline),
    },
    // Gives older posts their Explore topics, a few at a time (ADR 0060).
    { name: "post topics refill", run: (deadline: number) => refillPostTopics(env, refillTime(deadline)) },
    // Fills the search index from what already exists, then gives vectors to what waits.
    { name: "search backfill", run: (deadline: number) => backfillSearch(env, { deadline }) },
  ];
}

const checkReportedUntil = checkReported as (env: Env, deadline?: number) => Promise<unknown>;

/** Thrown after a run in which a job failed, so Cloudflare's Cron "Past Events" shows it. */
export class CronRunFailed extends Error {
  constructor(readonly failed: string[]) {
    super(`${failed.length} cron job${failed.length === 1 ? "" : "s"} failed: ${failed.join(", ")}`);
    this.name = "CronRunFailed";
  }
}

/**
 * One cron run: all jobs one after another inside the time budget. Every job runs even when an
 * earlier one fails; only at the end does the run reject, naming the failed jobs.
 */
export async function runCron(env: Env, scheduledTime: number): Promise<CronResult[]> {
  const results = await runInTurn(cronJobs(env, scheduledTime), { budgetMs: CRON_BUDGET_MS });
  const failed = results.filter((r) => r.status === "failed").map((r) => r.name);
  if (failed.length) throw new CronRunFailed(failed);
  return results;
}
