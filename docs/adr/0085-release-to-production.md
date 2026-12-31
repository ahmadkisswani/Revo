# 0085. Release to production in one click

Date: 2026-12-31
Status: accepted (replaces the "Promote staging to production" workflow of ADR 0022)

## Context

Ahmad wants staging → production to be one click in one place. The old "Promote" workflow
always took the newest main, could not pick or roll back a commit, did not build the phone app,
and did not check that migrations only add.

## Decision

- **One workflow**, `.github/workflows/release-production.yml`, started by hand only
  (`workflow_dispatch`). Inputs: `sha` (a main commit; empty = the newest main commit with green
  CI, which is what staging runs, as Cloudflare Workers Builds deploys every main push) or
  `rollback_to` (an older main commit, code only). `promote-production.yml` is removed.
- **Checks before approval** (job `check`, read-only): the commit is on main; CI's push run on
  main passed for that exact commit; a release is not older than the last one (tag
  `mobile-production`); every migration only adds (`scripts/migration-guard.mjs`, also run in
  CI). One old file (`apps/alerts/migrations/0002`, a table rebuild from before the rule) is
  allowed by its exact hash only.
- **Approval:** only the `deploy` job uses the GitHub environment `production` (required
  reviewer: Ahmad; deployment branch: main). Its two secrets, `CLOUDFLARE_API_TOKEN` and
  `CLOUDFLARE_ACCOUNT_ID`, live only there. `concurrency: production`, never cancelled.
- **Deploy:** each Worker's `deploy:production` script (migrations first) in the root script's
  order: alerts → moderation → search → API. The first release makes `PASSWORD_PEPPER` (passed with
  the API deploy, never shown) and `VAPID_PRIVATE_JWK`; if the secret names cannot be read for any
  reason other than "Worker not found", the run stops, so a second pepper is never made. Then
  `GET /api/v1/health` must answer `"env":"production"`.
- **Phone app:** release APK and unsigned .ipa with `REVO_API` = `production.apiOrigin` of
  `config/site.json` at that commit, published as "Revo mobile (production)", tag
  `mobile-production`, which only moves forward. Not built on a rollback. Until release signing
  exists the APK is signed with the runner's debug key (updating may need an uninstall).
- **Summary** on the run page: commit, Workers, pending migrations, health answer, release link.
- Actions are pinned by commit SHA; jobs get only the permissions they need (`contents: write`
  only in the publish job).

## Consequences

- Database data is never rolled back. A rollback deploys older code on the newer (only-added)
  tables.
- A main commit whose CI is still running cannot be released yet; the default then picks the
  newest green one and warns.
