# 0022 — Production: in Europe, released with one click

## Status

Accepted. The workflow was replaced by "Release to production" (ADR 0085).

## Decision

- **Production databases are in Eastern Europe (EEUR)**, close to Jordan. The eight empty
  databases made earlier in Virginia were deleted and made again with `primary_location_hint:
eeur` (19 Dec 2026, before any production data existed). Production Workers run next to them
  (`placement.region: "aws:eu-central-1"`). Staging stays in Virginia.
- **"Promote staging to production"** (`.github/workflows/promote-production.yml`), started by
  hand from the Actions tab, puts the latest `main` (what staging runs) on production:
  1. checks: typed confirmation, `main` only, CI passed for that commit, token present;
  2. builds the app, checks photo storage exists;
  3. makes the password pepper on the very first deploy only, inside the run, never shown, and
     never changes it afterwards;
  4. updates the databases (migrations only add) and deploys alerts → moderation → search → API;
  5. waits for `/api/v1/health` to answer from production.
- Only code moves. Staging's data stays on staging; demo data is never put on production.

## One-time setup

1. Cloudflare → My Profile → API Tokens → Create token → "Edit Cloudflare Workers" template,
   then add **D1: Edit**, **Queues: Edit**, **Vectorize: Edit** and **Workers R2 Storage: Edit**
   for this account.
2. GitHub → Settings → Environments → New environment `production`. Add secrets
   `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`. Optionally add yourself as a required
   reviewer, so each release waits for your approval.
3. Optional, on the production Workers in Cloudflare: the `FIREBASE_*` secrets (Continue with
   Google) and `OPENAI_API_KEY` on `revo-moderation` (photo checks). The workflow warns if they
   are missing.

## Going back

Cloudflare → Workers → the Worker → Deployments → roll back to the version before. Database
changes are not rolled back; migrations only add, so the older code still works with them.
