/**
 * The 5-minute cron runs its jobs one after another, never all at the same moment: many
 * queries reaching one D1 database together made it fail with "D1 DB is overloaded" (P1-3,
 * ADR 0064). A job that fails is logged by name and the next job still runs; the run ends with
 * one summary line. `runInTurn` itself never rejects: the caller decides (see cron-jobs.ts).
 */

import { isTransientD1Error } from "./d1-errors";

export interface CronJob {
  name: string;
  /** `deadline` is the time (ms) by which the run should end, so a long job can stop early. */
  run: (deadline: number) => Promise<unknown>;
  /** `false` for a job that is not safe to repeat: no retry after a transient D1 error. */
  retry?: boolean;
}

export interface CronOptions {
  /** How long one run may take; jobs not started by then wait for the next run. */
  budgetMs: number;
  /** Wait before the one retry after a transient D1 error. */
  retryDelayMs?: number;
  now?: () => number;
}

export interface CronResult {
  name: string;
  status: "ok" | "failed" | "skipped";
  ms: number;
  /** Why it failed, for the alert email (ADR 0086). */
  error?: string;
}

/** A run ends well before the next one starts (every 5 minutes). */
export const CRON_BUDGET_MS = 4 * 60_000;

export async function runInTurn(jobs: CronJob[], options: CronOptions): Promise<CronResult[]> {
  const now = options.now ?? Date.now;
  const deadline = now() + options.budgetMs;
  const results: CronResult[] = [];
  for (const job of jobs) {
    const started = now();
    if (started >= deadline) {
      results.push({ name: job.name, status: "skipped", ms: 0 });
      console.warn(
        JSON.stringify({ level: "warn", message: "cron job skipped: no time left", job: job.name }),
      );
      continue;
    }
    try {
      try {
        await job.run(deadline);
      } catch (error) {
        // D1 was busy or briefly unreachable: one more try after a short wait, if time is left.
        if (job.retry === false || !isTransientD1Error(error) || now() >= deadline) throw error;
        await new Promise((resolve) => setTimeout(resolve, options.retryDelayMs ?? 2_000));
        await job.run(deadline);
        console.warn(
          JSON.stringify({
            level: "warn",
            message: "cron job ok after retry",
            job: job.name,
            error: String(error),
          }),
        );
      }
      results.push({ name: job.name, status: "ok", ms: now() - started });
    } catch (error) {
      results.push({
        name: job.name,
        status: "failed",
        ms: now() - started,
        error: String(error).slice(0, 300),
      });
      console.error(
        JSON.stringify({ level: "error", message: "cron job failed", job: job.name, error: String(error) }),
      );
    }
  }
  summarize(results, now() - (deadline - options.budgetMs));
  return results;
}

/** One line per run, so a log search shows at a glance what ran, what failed and what waited. */
function summarize(results: CronResult[], ms: number): void {
  const named = (status: CronResult["status"]) =>
    results.filter((r) => r.status === status).map((r) => r.name);
  const failed = named("failed");
  const line = JSON.stringify({
    level: failed.length ? "error" : "info",
    message: "cron run done",
    ok: named("ok"),
    failed,
    skipped: named("skipped"),
    ms,
  });
  if (failed.length) console.error(line);
  else console.log(line);
}
