# 0016 — Moderation: block bad content, strikes and suspensions

## Status

Accepted.

## Context

Revo needs to keep racism, sexual content and insults out, like the big social apps do, at
no cost while it is small. It should also be its own service (ADR 0014).

## Decision

- **Its own Worker**, `revo-moderation` (`apps/moderation`), with its own D1 database and no
  public address. The main Worker calls it through the `MODERATION` service binding:
  `check(me, texts)` before publishing, and `suspendedUntil(me)` for every write and the session.
- **Checked before publishing:** posts, comments (new and edited), listings, chat messages,
  name and bio, car nicknames.
- **Two layers, both free:**
  1. A word list, always on: English from `obscenity` (catches "a55hole", "f.u.c.k"), and Revo's
     own Arabic list with letter normalization. Names like "Dick" and "pussycat" are allowed.
  2. Llama Guard 3 on Workers AI: blocks hate (S10), sexual content (S3, S12), child abuse (S4)
     and violent crimes (S1). Each day's checks are counted in D1 and stop at `AI_DAILY_CHECKS`
     (300), inside the free 10,000 Neurons a day, so Revo never pays. After that, and if the AI
     fails, only the word list runs. Local development has no AI.
- **Strikes:** every block is a strike, kept with a 280-character excerpt for appeals.
  - Bad words: 3 strikes in 30 days → a warning; another strike within 30 days → a suspension.
  - Hate, sexual content, child abuse, violence → a suspension at once.
  - Suspensions grow: 3 days, 30 days, then a ban.
- **Suspended accounts** can read but every write outside `/auth` answers 403 `suspended`.
  The app shows a banner with the end date on every screen.
- **The person is told** what happened: blocked, warned or suspended (422 `content_blocked`).

- **Photos** (posts, listings, car photos, profile pictures) go to OpenAI's free moderation
  model (`omni-moderation-latest`) before they are saved: nudity, child abuse and graphic
  violence are blocked, with the same strikes. Plain "violence" is allowed (car crash photos).
  The key is the Worker secret `OPENAI_API_KEY` on the moderation Worker only.
- **Text fallback:** when Llama Guard can't check (daily cap reached, or it fails), OpenAI checks
  the text instead. If neither can answer, the text or photo is allowed and the failure is logged.

## Next

- A Report button, appeals, and a small admin page to review strikes.

## Consequences

- AI makes mistakes, so appeals and review are the next step. Car words like "beast" and
  "killer exhaust" are tested to pass.
- One extra in-process call per write (the suspension check).
