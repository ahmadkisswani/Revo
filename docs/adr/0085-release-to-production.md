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
  order: alerts → moderation → search → API, with `--var GIT_SHA:<commit>` on the API. Then
  `GET /api/v1/health` must answer `"env":"production"` and `"version":"<commit>"` (new field,
  null when not set).
- **First-release secrets** (`PASSWORD_PEPPER`, `VAPID_PRIVATE_JWK`), by
  `scripts/release-secret.mjs` over the Cloudflare API: created only when the secret is not in
  the Worker's secret list (or the Worker does not exist: error code 10007 in the JSON answer,
  nothing else) **and** the production database has no rows depending on it (`accounts`;
  `push_subscriptions` and `push_devices`). Any other error, a failed query or rows found stops
  the release ("restore the old value by hand"). This also covers a renamed production Worker.
- **Tools from main:** the guard and the secret check always come from the workflow's own main
  commit, the migrations and code from the target; so a rollback to an older commit works.
- **Migration guard:** one left-to-right scan (texts, quoted names, `--` and `/* */` comments in
  the order they appear); blocks DROP, TRUNCATE, RENAME, DELETE FROM / UPDATE … SET without
  WHERE, REPLACE INTO / INSERT OR REPLACE / ON CONFLICT REPLACE.
- **Half deploy:** run again with the same commit (migrations already applied are skipped), or
  roll back.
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
