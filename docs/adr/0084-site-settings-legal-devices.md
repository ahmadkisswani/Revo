# 0084. One file for site settings; Privacy, Terms, Help; web Devices

Date: 2026-12-31
Status: accepted

## Context

Ahmad will buy a domain and may change the contact email or the company name. The staging and
production addresses were written in many places (wrangler vars, alerts VAPID subject, workflow
files, the phone app's default API). Revo also had no Privacy, Terms or Help pages, and the
website had no Devices screen although the phone app has one (ADR 0083).

## Decision

- **`config/site.json`** holds, for `staging` and `production`: `companyName`, `contactEmail`,
  `publicOrigin`, `apiOrigin`. Not secrets. `@revo/contracts/site` types and checks it (a test
  fails on a bad email or a non-https address).
  - API: `GET /api/v1/config` (public, cached 5 minutes) answers the values of its `APP_ENV`;
    local development answers staging's name and email with the address it was asked on.
    Shared-link previews (og:url) use `publicOrigin`; allowed browser origins add the site's two
    addresses, so `APP_ORIGINS` lists only extra ones.
  - Alerts: the web-push VAPID subject is `mailto:<contactEmail>` of `SITE_ENV`.
  - Website: Privacy, Terms, Help and every shared/copied link and QR code use `/config`.
  - Phone: `scripts/mobile-gen.mjs` writes `lib/site.g.dart` (CI checks it is fresh); CI passes
    `REVO_API` from the file; `SiteController` asks `/config` once and the file's values stand in.
  - Workflows (mobile builds, seed, promote) read the file with `jq`.
  - A manual workflow "Change site settings" checks the inputs and opens a PR that changes the
    file. Merging it is the one click.
- **Privacy, Terms, Help**: public routes `/privacy`, `/terms`, `/help` (signed in or out), linked
  from Settings ("About and help") and under sign-in/sign-up, on web and phone, with the same
  i18n texts in the same order (`apps/web/src/lib/legal.ts`, `features/legal`). The texts were
  written from the code (retention, moderation, deletion, age). Only the effective date is a
  placeholder. They are a draft and need a legal check before production.
- **Web Devices**: Settings › Devices, a clone of the phone screen on `GET/DELETE /auth/devices`.

## Consequences

- A new domain still needs the Cloudflare custom domain and the Firebase authorized domain set
  by hand (README). Passkeys belong to the old domain.
- PRs opened by the workflow's token don't start CI; close and reopen them.
