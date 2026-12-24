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

## Update: Google photo (step 2)

- Each Google sign-in saves the token's photo address in `identities.photo_url` (one new column), only if it is on Google's photo host (`lhN.googleusercontent.com`, https). Any other address is ignored, so Revo never fetches a place someone slipped into a token.
- Someone with no profile photo sees "Use the photo from your Google account?" with a preview served through Revo (Google doesn't see who looks). Only "Use it" sets it, after the same photo checks as an upload. Redirects are not followed; the download times out after 5 seconds.

## Update: asked when needed (step 3)

- Creating a Market listing, starting a new chat request (a first message to someone who doesn't follow you) and sharing need a birth year. Without one the API answers `428 details_needed` with `fields: { birthYear }`.
- The web app's shared request function shows a small "One quick thing" sheet, saves the year, and sends the same request again, so the action carries on by itself. Phone apps do the same with the same answer.
- **Child safety:** an adult can't start a chat request with someone under 18 (`chat.minor`); if the young person follows the adult, that was their choice and it's allowed. Teenagers can message each other. Age is counted by birth year only, so it errs on the young side.
- Test people get an adult birth year by default.

## Later steps

Using details in suggestions, download my data, delete my account.
