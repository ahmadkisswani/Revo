# 0042. Download my data

Date: 2026-12-24 · Status: accepted

## Context

People have the right to get a copy of their personal data (Jordan PDPL 2023, GDPR art. 15 and 20). It must be easy to find (Settings › Your data) and must never leak secrets or other people's data.

## Decision

- `GET /api/v1/people/me/export` returns one JSON file (`revo-data-YYYY-MM-DD.json`, `Content-Disposition: attachment`, `no-store`), only for the signed-in person, rate limited.
- It holds what Revo keeps about you, read from each module's own database: account, sign-in methods (provider only), passkeys (name, dates), sessions (dates, device), profile, About you, follows both ways, blocks, cars, posts, comments, likes, Market listings and the messages you sent, chat messages you sent, groups you own or joined, active days.
- **Not included:** messages other people sent you and other people's posts (theirs, not yours).
- **Never included:** any column whose name says hash, secret, public key, challenge or token is dropped, whatever table it is in, so a future column can't leak by accident (tested).
- Photos are listed by their stored keys; the photos themselves stay viewable in the app.
- Alerts, reports and search data live in other Workers; they can be added later through their service bindings.
