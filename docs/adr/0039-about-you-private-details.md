# 0039. "About you": private details, suggested not forced

Date: 2026-12-24 · Status: accepted (step 1 of several)

## Context

Revo knows almost nothing about people beyond name and email, so it can't show meets, groups and parts near them. People won't fill long forms, and personal data must be collected minimally and with consent (Jordan PDPL 2023, GDPR).

## Decision

- **A private table** `private_details` (people database, new table only): country, city, birth year, gender, language, time zone, plus two privacy switches. Returned only by `GET/PUT /api/v1/people/me/details`, to its owner. Never copied into profiles, posts or search.
- **Everything optional.** Features that truly need an item will ask for it at that moment (birth year for selling in the Market or messaging new people; city when listing for sale). That comes in a later step.
- **Suggested, never saved by itself.** The form starts with Cloudflare's guess from the network connection (country, city, time zone; city-level, no permission prompt, not stored) and the app's language, marked "Suggested from your connection". Only Save stores anything.
- **No GPS for now.** Turning exact coordinates into a city needs either a map service that receives the person's position (sharing with a third party) or a large city database in the app; for a city field the network guess is enough, and the person can edit it.
- **Google:** basic sign-in only gives name, email and photo. Name and email are already used; offering the Google photo is the next step. Birthday and gender would need extra Google permissions that need Google's review; not worth it.
- **Privacy switches:** "Use my details for suggestions" (on by default, can be switched off) and "Share with partners" (off by default; nothing is shared with anyone today; turning it on is only a recorded choice).
- **A one-tap card** on Me ("Find people near you", Add / Skip) while country or birth year is missing; Skip is remembered.
- Free text (city) goes through the same word checks as a bio. Birth year must give an age of at least 13.

## Later steps

Google photo, asking for birth year/city at the moment a feature needs it, using details in suggestions, download my data, delete my account.
