# When something breaks: alerts and getting data back

Revo emails the contact address of `config/site.json` when it needs a person (ADR 0086). This page
says what each email means, and how to get data back.

Run the commands from `apps/api`, signed in with `npx wrangler login`. They use production; for
staging write `--env staging`.

## What the alert emails mean

| The email says                         | What happened                                               | What to do                                                                             |
| -------------------------------------- | ----------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| The background job "…" failed          | One job of the 5-minute cron stopped. It runs again itself. | One email: usually nothing. The same one again 6 hours later: read the reason, fix it. |
| … event(s) in X_DB are parked          | The queue refused an event 10 times.                        | [Send parked events again](#send-parked-events-again)                                  |
| Events failed every retry              | The code could not handle an event, 6 times.                | [Send failed events again](#send-failed-events-again), after fixing the cause          |
| … server errors in one hour            | People got an error (5xx). The most common are listed.      | If it began with a release: **Release to production** → **roll back to**               |
| (Cron "Past Events") health check fail | Revo could not check itself or send the email.              | Look at Cloudflare → Workers → `revo` → Logs, and Email Service                        |

**What these emails cannot tell you:** that Revo, its cron or Cloudflare is down completely, as
then nothing runs that could send one. Use a free uptime checker from outside for that, on
`https://<the site>/api/v1/health` (it answers `"status":"ok"`).

### Send parked events again

`X_DB` is the name in the email.

```bash
npx wrangler d1 execute X_DB --remote --env production --command \
  "SELECT id, type, attempts, last_error FROM outbox WHERE status = 'parked'"
npx wrangler d1 execute X_DB --remote --env production --command \
  "UPDATE outbox SET status = 'pending', attempts = 0 WHERE status = 'parked'"
```

The next cron run (5 minutes) sends them.

### Send failed events again

Fix and release the cause first, or they fail again. Do it within 7 days: after that the event's
row in its outbox is cleaned up, and only the copy in `failed_events` (14 days) is left.

```bash
npx wrangler d1 execute ANALYTICS_DB --remote --env production --command \
  "SELECT id, type, failed_at, payload FROM failed_events ORDER BY failed_at DESC"
```

Then, with the event's id, in the database that published it:

```bash
npx wrangler d1 execute X_DB --remote --env production --command \
  "UPDATE outbox SET status = 'pending', attempts = 0, sent_at = NULL WHERE id = 'THE-ID'"
```

`X_DB` is one of `AUTH_DB`, `PEOPLE_DB`, `GARAGE_DB`, `MARKET_DB`, `POSTS_DB`. If you don't know
which, run it on each: it only changes the one that has that id.

## Getting data back

Cloudflare keeps the history of every D1 database by itself ("Time Travel"): **any minute of the
last 30 days** on the Workers Paid plan, 7 days on the free plan. There is nothing to turn on.

| Data                                             | Can it come back?                                                                     |
| ------------------------------------------------ | ------------------------------------------------------------------------------------- |
| The 11 databases                                 | Yes, to any minute of the last 30 days                                                |
| A whole database deleted by mistake              | Within 7 days: `npx cf d1 undelete <database id>`. Its older history is then gone     |
| Photos (R2)                                      | **No.** A deleted photo is gone. Restored posts may show missing photos               |
| Search index                                     | Yes, and it can be rebuilt from the other databases                                   |
| `PASSWORD_PEPPER`, `VAPID_PRIVATE_JWK` (secrets) | **No.** Cloudflare never shows them. Never delete the `revo` or `revo-alerts` Workers |

### Before a restore

A restore **replaces the whole database**. Everything written after the chosen minute is lost, for
everyone. So:

- **Bad code, good data?** Roll the code back instead. No restore.
- **A few rows are wrong?** Fix those rows. No restore.
- **Much is wrong or gone?** Restore, only the databases that are damaged.

Each module has its own database, so after a restore they can disagree: a car that is back in the
garage while its automatic post is gone, or the other way round. The app copes with missing things,
but restore as few databases as you can.

### Restore, step by step

Try it once on staging before you ever need it.

1. Find the last good minute, in UTC. When in doubt, a little earlier.
2. See the point it would go back to. This changes nothing:

   ```bash
   npx wrangler d1 time-travel info POSTS_DB --env production --timestamp "2026-12-31T14:05:00Z"
   ```

3. Restore. **Keep the "previous bookmark" it prints: that is the undo.**

   ```bash
   npx wrangler d1 time-travel restore POSTS_DB --env production --timestamp "2026-12-31T14:05:00Z"
   ```

4. If a release changed that database after the chosen minute, its new tables are gone too. Put
   them back:

   ```bash
   npx wrangler d1 migrations apply POSTS_DB --remote --env production
   ```

5. Open the app and check. Worse than before? Undo:

   ```bash
   npx wrangler d1 time-travel restore POSTS_DB --env production --bookmark "THE-PREVIOUS-BOOKMARK"
   ```

For `ALERTS_DB`, `MODERATION_DB` and `SEARCH_DB` add `-c ../alerts/wrangler.jsonc` (or
`../moderation/…`, `../search/…`).

### After a restore

- **`AUTH_DB`:** new accounts since that minute are gone, changed passwords are the old ones again,
  and signed-out sessions may be open again. Sign everyone out:
  `UPDATE sessions SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE revoked_at IS NULL`
- **Deleted accounts:** people whose account was erased after that minute are back in the restored
  database. They asked to be deleted, so they must be erased again. The logs name them:
  `account deleted for good`. (Production keeps 1 in 100 log lines, so ask Claude to compare the
  databases too.)
- **`MODERATION_DB`:** strikes, suspensions and bans since that minute are gone.
- **Search** shows old or missing things after any restore. Rebuild it; it takes some cron runs:

  ```bash
  npx wrangler d1 execute SEARCH_DB --remote --env production -c ../search/wrangler.jsonc --command "DELETE FROM backfill"
  ```

## Older than 30 days

Time Travel stops at 30 days. For a copy that lasts longer, export now and then, at a quiet hour (a
running export blocks that database):

```bash
npx wrangler d1 export AUTH_DB --remote --env production --output auth-2026-12-31.sql
```

The file holds real people's data (emails, messages): keep it encrypted, never in the repository,
and delete old ones, or deleted accounts live on in them. `SEARCH_DB` can't be exported and imported
again (it has a word index); it is rebuilt instead.
