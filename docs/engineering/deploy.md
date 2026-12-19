# Deploying Revo

## How staging deploys

A merge to `main` starts **Cloudflare Workers Builds** (connected to the `revo-staging` Worker):

1. Workers Builds installs dependencies once (`npm clean-install`).
2. Build command: `npm run build -w @revo/web` (the app).
3. Deploy command: `npm run deploy:staging` (root), which runs, in order and stopping at the first
   failure:
   1. **each service Worker** (today: `@revo/alerts`, `@revo/moderation`, then `@revo/search`): its database
      migrations, then its deploy;
   2. **the main Worker** (`@revo/api`): its database migrations, then its deploy.

Services go first because the main Worker's service bindings need them to exist. A service's new
version must keep working with the main Worker that is still live (only add methods, never
remove or change one in the same release). Database migrations only add things, so a migration
that ran before a failed deploy is safe for the code that is still live.

## Worker names in Workers Builds

Workers Builds sets `WRANGLER_CI_OVERRIDE_NAME` (and `WRANGLER_CI_MATCH_TAG`) so that every
`wrangler deploy` in the build goes to the connected Worker, `revo-staging`. Service Workers must
deploy under their own names, so their deploy scripts clear those two settings for that one
command (`env -u WRANGLER_CI_OVERRIDE_NAME -u WRANGLER_CI_MATCH_TAG wrangler deploy`). The main
Worker keeps them.

Without that, a service deploy is uploaded as `revo-staging` itself. Cloudflare refuses it because
the service does not export `LiveHub` (error 10064), and nothing changes; that is what happened
on 18 December 2026.

| Worker                     | Staging                   | Production        | Config                           |
| -------------------------- | ------------------------- | ----------------- | -------------------------------- |
| Main (app + API + LiveHub) | `revo-staging`            | `revo`            | `apps/api/wrangler.jsonc`        |
| Alerts service             | `revo-alerts-staging`     | `revo-alerts`     | `apps/alerts/wrangler.jsonc`     |
| Moderation service         | `revo-moderation-staging` | `revo-moderation` | `apps/moderation/wrangler.jsonc` |
| Search service             | `revo-search-staging`     | `revo-search`     | `apps/search/wrangler.jsonc`     |

Every deploy script names its environment (`--env staging` / `--env production`), and production
has no pipeline yet, so a staging build can never deploy to production.

## Durable Objects

`LiveHub` belongs to the main Worker (`revo-staging`, `revo`) and is declared there with the
migration tag `v1-live`. Never move, rename or delete it without a `renamed_classes` /
`transferred_classes` migration; never use a `deleted_classes` migration to get past an error.

## If a deploy fails

- Nothing is half-deployed: each Worker is uploaded in one step, and Cloudflare keeps the last
  good version live when an upload is refused.
- Read the build log in the dashboard (Workers → revo-staging → Deployments) or ask Claude to read
  it through the API.
- To roll back the main Worker: dashboard → revo-staging → Deployments → pick the last good
  version → Rollback, or `npx wrangler rollback --env staging` from `apps/api`.
