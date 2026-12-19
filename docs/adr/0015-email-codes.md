# 0015 — Email codes: confirm new accounts and reset passwords

## Status

Accepted.

## Context

Anyone could sign up with an email they do not own, and a person who forgot their password had
no way back in. Revo also could not trust an account's email, so Google sign-in has to refuse
an existing email instead of linking to it.

## Decision

- **Cloudflare Email Service** sends the emails through the `send_email` binding `EMAIL`
  (staging and production only). There is no API key; the binding may only send from
  `noreply@ahmadkisswani.site` (`EMAIL_FROM`), a domain onboarded to Email Service.
- **A 6-digit code** (uniform random), only its SHA-256 stored (with purpose, account and the
  password pepper). It works for 10 minutes and for at most 5 tries. A new code can be asked for
  once a minute and 5 times an hour; the check and the save are one SQL statement.
- **Confirm email:** sign-up sends a code in the background. Until it is typed, the account can
  read but every write outside `/api/v1/auth/` answers 403. Google sign-ups start confirmed.
  Accounts made before this change are asked once, the next time they open the app.
- **Forgot password:** `POST /auth/password/forgot` always answers 204, sent or not, so it cannot
  be used to find out who has an account. `POST /auth/password/reset` with the right code sets the
  new password, confirms the email, signs out every other session and signs in this device, in
  one transaction.
- **Local development** has no binding: emails are logged and every code is `123456`, the same
  "development only" rule as the password pepper. Staging and production fail closed if the
  binding is missing.
- The email is short, in English or Arabic from the browser's language.

## Consequences

- Fewer fake accounts, and people can recover their account by themselves.
- A follow-up can link Google to an existing account automatically when that account's email
  is confirmed.
- Email Sending is in beta and needs the Workers Paid plan.
