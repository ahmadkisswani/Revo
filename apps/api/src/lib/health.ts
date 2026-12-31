import { SITE } from "@revo/contracts/site";
import type { Env } from "../env";
import { apiHoursSince } from "./analytics";
import type { CronResult } from "./cron";
import {
  failedEventRows,
  insertFailedEvent,
  recentNotices,
  saveNotices,
  topApiErrorRows,
} from "./health-repository";
import { sendMail } from "./mail";
import { OUTBOX_DATABASES } from "./outbox";
import { parkedSince } from "./outbox-repository";

/**
 * Error alerts by email (ADR 0086). After each 5-minute cron run, Revo looks at its own health and
 * writes to the contact address of config/site.json when something needs a person. What to do then:
 * docs/engineering/recovery.md.
 */

/** This many server errors (5xx) in one hour is a problem, not a hiccup. */
export const ERRORS_PER_HOUR = 20;
/** The same problem is emailed at most this often. */
export const REPEAT_MS = 6 * 3_600_000;
const TOP_ERRORS = 5;

interface Problem {
  /** What is remembered as "already emailed". */
  key: string;
  text: string;
}

const hourOf = (time: number) => new Date(time).toISOString().slice(0, 13);

function failedJobs(results: CronResult[]): Problem[] {
  return results
    .filter((result) => result.status === "failed")
    .map(({ name, error }) => ({
      key: `job:${name}`,
      text: `The background job "${name}" failed: ${error ?? "no reason given"}`,
    }));
}

/** Events the outbox gave up sending. A database that can't be read already fails the relay job. */
async function parkedEvents(env: Env, since: string): Promise<Problem[]> {
  const counts = await Promise.all(OUTBOX_DATABASES.map((db) => parkedSince(env, db, since).catch(() => 0)));
  return OUTBOX_DATABASES.flatMap((db, i) =>
    counts[i]
      ? [{ key: `parked:${db}`, text: `${counts[i]} event(s) in ${db} could not be sent and are parked.` }]
      : [],
  );
}

async function failedEvents(env: Env, since: string): Promise<Problem[]> {
  const rows = await failedEventRows(env, since);
  if (rows.length === 0) return [];
  const list = rows.map((row) => `${row.n} × ${row.type}`).join(", ");
  return [{ key: "failed-events", text: `Events failed every retry and are kept in failed_events: ${list}` }];
}

async function serverErrors(env: Env, now: number): Promise<Problem[]> {
  // The hour before too: errors at 13:58 are otherwise never seen by the 14:00 run.
  const since = hourOf(now - 3_600_000);
  const worst = Math.max(0, ...(await apiHoursSince(env, since)).map((hour) => hour.errors));
  if (worst < ERRORS_PER_HOUR) return [];
  const top = await topApiErrorRows(env, since, TOP_ERRORS);
  const lines = top.map((row) => `\n    ${row.n} × ${row.route}: ${row.message}`).join("");
  return [{ key: "server-errors", text: `${worst} server errors in one hour.${lines}` }];
}

/** Emails the problems found now that were not emailed lately. Throws when it could not tell anyone. */
export async function checkHealth(env: Env, results: CronResult[], now: number): Promise<void> {
  const lately = new Date(now - REPEAT_MS).toISOString();
  const found = [
    ...failedJobs(results),
    ...(await parkedEvents(env, lately)),
    ...(await failedEvents(env, lately)),
    ...(await serverErrors(env, now)),
  ];
  if (found.length === 0) return;
  const told = await recentNotices(env, lately);
  const problems = found.filter((problem) => !told.has(problem.key));
  if (problems.length === 0) return;

  await sendMail(env, { to: contactOf(env), ...healthEmail(env, problems) });
  // Only after the email went out, so a failed one is tried again in 5 minutes.
  await saveNotices(
    env,
    problems.map((problem) => problem.key),
    new Date(now).toISOString(),
  );
}

const contactOf = (env: Env) => (env.APP_ENV === "production" ? SITE.production : SITE.staging).contactEmail;

const escapeHtml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function healthEmail(env: Env, problems: Problem[]) {
  const text = [
    `Revo (${env.APP_ENV}) needs a look:`,
    ...problems.map((problem) => `- ${problem.text}`),
    "What to do: docs/engineering/recovery.md in the Revo repository.",
    "The same problem is not emailed again for 6 hours.",
  ].join("\n\n");
  return {
    subject: `Revo ${env.APP_ENV}: ${problems.length} problem${problems.length === 1 ? "" : "s"}`,
    text,
    html: `<pre style="font-family:sans-serif;white-space:pre-wrap">${escapeHtml(text)}</pre>`,
  };
}

/** The dead-letter queues of wrangler.jsonc: "revo-events-dlq", "revo-events-dlq-staging". */
export const isFailedEventsQueue = (queue: string) => /-dlq(-|$)/.test(queue);

/**
 * Saves events that failed every retry. Cloudflare deletes them from the dead-letter queue after
 * 4 days; here they stay 14 days and `checkHealth` emails about them.
 */
export async function keepFailedEvents(
  env: Env,
  messages: readonly Message<unknown>[],
  now = Date.now(),
): Promise<void> {
  for (const message of messages) {
    const event = message.body as { id?: unknown; type?: unknown } | null;
    try {
      await insertFailedEvent(env, {
        id: typeof event?.id === "string" ? event.id : message.id,
        type: typeof event?.type === "string" ? event.type : "unknown",
        payload: JSON.stringify(event),
        failedAt: new Date(now).toISOString(),
      });
      message.ack();
    } catch (error) {
      console.error(
        JSON.stringify({
          level: "error",
          message: "failed event not saved",
          id: message.id,
          error: String(error),
        }),
      );
      message.retry({ delaySeconds: 60 });
    }
  }
}
