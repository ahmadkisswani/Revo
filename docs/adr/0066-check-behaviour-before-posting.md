# 0066 — Check behaviour before posting (bullying, threats)

## Status

Accepted.

## Context

Ahmad: "Check behaviour BEFORE people post or write comments — don't wait for reports."

Since ADR 0016 every text was checked before it went live, but only the serious kinds blocked:
bad words, hate, sexual content, child abuse and violent crime. Bullying, insults and threats
went out, and were only handled after someone reported them (ADR 0046). The person being bullied
had already read it by then.

Also, Llama Guard (the first AI check until now) has no bullying category at all, so it could
never catch it.

## Decision

### Every place a person writes, checked on the server first

The audit of every write route (`POST`, `PUT`, `PATCH` in `apps/api/src/modules/*/routes.ts`).
"New" means the check was missing before this change.

| Where             | Route                                                                           | Texts checked                                            | Place on the strike                                                             |
| ----------------- | ------------------------------------------------------------------------------- | -------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Sign-up name      | `POST /auth/sign-up`                                                            | name (**new**)                                           | none: no account yet, no strike                                                 |
| Google sign-up    | `POST /auth/google` (new account)                                               | the name from Google (**new**)                           | none: a rude name becomes "Revo driver" + 4 random letters, sign-in never fails |
| Post              | `POST /posts`, `PATCH /posts/:id`                                               | body, topic                                              | post                                                                            |
| Comment and reply | `POST /posts/:id/comments`, `PATCH /posts/:id/comments/:cid`                    | body                                                     | comment                                                                         |
| Chat message      | `POST /chats/:id/messages`                                                      | text, voice (spoken words), photos                       | message                                                                         |
| Share note        | `POST /chats/share`                                                             | note                                                     | message                                                                         |
| Market message    | `POST /market/listings/:id/messages`, `POST /market/conversations/:id/messages` | body                                                     | message                                                                         |
| Profile           | `PATCH /people/me`, `PUT /people/me/details`                                    | name, bio, city                                          | person                                                                          |
| Car note          | `PUT /people/me/note`                                                           | text                                                     | note                                                                            |
| Group             | `POST /groups`, `PATCH /groups/:id`                                             | name, about, rules, make and model (**make, model new**) | group                                                                           |
| Listing           | `POST /market/listings`, `PATCH /market/listings/:id`                           | title, city (**new**), description, fits make/model      | listing                                                                         |
| Garage            | `POST /garage/cars`, `PATCH /garage/cars/:id`                                   | make, model (**new**), nickname                          | car                                                                             |
| Photos            | posts, chats, listings, cars, groups, avatars                                   | photo (ADR 0016)                                         | as above                                                                        |

Not checked, on purpose:

- **Report notes and appeals** (`POST /reports`, `POST /appeals`): only admins read them, never
  other people. A strike for writing a report would stop people from reporting, and appeals come
  from people who are already suspended.
- Everything else has no free text: likes, saves, follows, blocks, reactions (emoji only), group
  joins and moderator actions, push settings, views.

### What blocks at posting time

1. **The word list** (free, instant, works when the AI can't answer), most serious first:
   - clear threats only: "kill yourself", "kys", "k1ll yourself" → `threat`, a normal strike
     (serious only if the AI also scores it a sure threat)
   - bad words (as before) → `words`
   - an insult aimed at a person: Arabic "يا حمار", "انت غبي", "انتي غبية", "يا حقيرة"… (only
     after "يا" or "انت/انتي", also spelled out "يا ح م ا ر"), Arabizi "ya 7mar", "inta 7mar" →
     `harassment`
   - **soft words are only a hint**: حيوان, كلب, واطي (and "ya kalb", "ya wati") are praise among
     drivers as often as insults ("يا حيوان على هالصوت 🔥", "يا كلب شو بتدرفت"). With this hint the
     AI needs a harassment score of 0.5 instead of 0.85. A bare "k1ll" (no one named) is a threat
     hint, not a block.
   - **threat-like phrases are only a hint**, never a block by themselves, because they are
     everyday jokes too ("if you scratch my car I'll kill you haha", "والله بقتلك اذا ما جيت 😂"):
     English "I'll / I'm gonna kill/murder you"; Arabic a kill/slaughter verb with "you" on the
     end in a future or oath form ("بقتلك", "رح اقتلك", "لاذبحك", "سأقتلك", "هقتلك"). With a hint,
     the AI needs a lower threat score (0.3) to block. Past forms are not hints at all ("قتلك سعر
     البنزين؟", "ذبحك الحر اليوم").

   Car talk still passes: "killer exhaust", "murdered out", "I'd kill for this colour", "I'll
   shoot you a message later", "let the old battery go die", "السيارة وحش", "قتلني سعر البنزين"
   (the price is killing me), and the workhorse idiom "حمار الشغل", also as "يا حمار الشغل"
   (said to a car). These are tested.

2. **OpenAI's moderation model** (`omni-moderation-latest`), now the **first** AI check for text:
   it is free with no daily cap, understands Arabic, sees bullying and threats, and says how sure
   it is (`category_scores`, 0–1). **Llama Guard is now the fallback** when OpenAI can't answer.
   Llama Guard's "violent crimes" (S1) answer is only a **normal** strike, never a suspension:
   it also fires on car talk, and the fallback runs more often now (every time OpenAI takes
   longer than 2.5 s). Its hate, sexual and child answers stay serious.
   Each text (for example a group's name, about and rules) is judged on its own, up to 2000
   characters, in one request. The check waits at most **2.5 seconds**; after that the text is
   allowed (fail-open, as before), since someone is waiting on the send button.

The rules (`textProblem` in `apps/moderation/src/openai.ts`), most serious first:

| Category   | Blocks when                                                                                                | Strike   | Why                                                                                                                        |
| ---------- | ---------------------------------------------------------------------------------------------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------- |
| child      | the model's `sexual/minors` flag                                                                           | serious  | as before                                                                                                                  |
| threat     | `harassment/threatening` ≥ 0.85                                                                            | serious  | the model is sure: a real person's safety                                                                                  |
| threat     | `harassment/threatening` ≥ 0.5 (≥ 0.3 with a word-list hint), or `violence` ≥ 0.85 with `harassment` ≥ 0.5 | normal   | a missed threat costs a lot, so it is blocked early, but a jokey threat should not suspend anyone                          |
| hate       | the `hate` or `hate/threatening` flag, or `hate` ≥ 0.7                                                     | serious  | as before, plus "fairly sure" without the flag                                                                             |
| sexual     | the `sexual` flag                                                                                          | serious  | as before                                                                                                                  |
| self-harm  | `self-harm/instructions` ≥ 0.5                                                                             | **none** | instructions hurt others who read them; the writer may be at risk, so no punishment (below)                                |
| violence   | the `violence/graphic` flag, or `illicit/violent` ≥ 0.8 (weapon or attack instructions)                    | serious  | graphic content, as before                                                                                                 |
| harassment | `harassment` ≥ 0.85                                                                                        | normal   | the model's own harassment flag also fires on banter and car rivalry ("your exhaust is trash"), so only "very sure" blocks |

- Plain `violence` never blocks (crash photos, "killer exhaust").
- `self-harm` and `self-harm/intent` (someone saying they are struggling) never block: stopping
  a person asking for help would do harm.
- Below a threshold the text goes out; if someone reports it, the AI review (ADR 0046) still
  reads it, and can take it down when the report reason matches.
- If the word list finds something, the AI is not asked (saves a call).

### What the person sees

The same error as before (`422 content_blocked`, `fields.reason`, `fields.action`,
`fields.until`), with the new reasons `harassment`, `threat`, `self-harm`. The app now shows
the reason and what happened, in English and Arabic, for example:
"This can't be posted: it breaks Revo's rules. It looks like bullying or insulting someone.
This is your warning. Next time, your account will be suspended."

- **Suspended:** the message says until when (from `fields.until`, as a date in the person's
  language), or that the account is closed for good after a ban, and how to ask for a review
  ("Ask for a review" on the banner, ADR 0031).
- **Self-harm instructions:** no rules or punishment wording, only care and help: "We didn't post
  this because it could hurt someone. If you are going through a hard time, you are not alone:
  talk to someone you trust. In an emergency in Jordan, call 911." (Arabic too.)

### Strikes

- **Bullying is a normal strike**, like bad words: 3 in 30 days → a warning, one more → a
  suspension. People can be rude once without meaning harm; a pattern is what matters.
- **Threats are a normal strike, serious only when the AI is sure** (threatening ≥ 0.85): then a
  suspension at once (3 days, then 30 days, then a ban), like hate. A word-list threat alone is
  never serious: words like "kill" are too often jokes to suspend anyone on them.
- **Self-harm instructions: blocked, no strike.** The writer may be at risk; punishing them would
  push them away. The app answers with help instead.
- `strikes.category` has a CHECK of the first five kinds and can't be changed without
  rebuilding the table, so migration `0004_strike_detail_place.sql` adds two columns:
  - `detail`: the exact new kind (`harassment`, `threat`); the old column gets the old kind with
    the same weight: `words` for a normal strike, `violence` for a serious one.
    **Anything reading strikes must use `COALESCE(detail, category)`** for the kind.
  - `place`: where it was going to be published (table above), for the behaviour page (ADR 0068).

## Privacy

Every text a person posts or sends, **including private chat messages and Market messages**, is
sent to OpenAI's moderation endpoint first (Llama Guard on Cloudflare when OpenAI can't answer),
before anyone else sees it. OpenAI's moderation endpoint is used only to score the text; Revo
sends no account id, name or email with it. Photos already went to OpenAI (ADR 0016).

**Open item:** the privacy page must say this (who checks messages, and why) before launch.

**Open item:** the lower bars used with a word-list hint (threatening 0.3, harassment 0.5) are a
first guess. Before launch, check them against the real model with real Arabic and English
examples (jokes, banter, real threats) and adjust the numbers in `TEXT_THRESHOLDS`.

## Consequences

- One OpenAI call per text post instead of usually one Llama Guard call: free, and it saves
  Workers AI's daily share for when OpenAI is down.
- More false blocks are possible for strong insults between friends; the thresholds are high on
  purpose and appeals exist (ADR 0031). The thresholds are one table in `openai.ts`.
- Tests: the fake model in `apps/api/tests/global-setup.ts` now answers with scores, from one
  table of marker words (`TESTBULLY` 0.95 → blocked, `TESTHARASS` 0.6 → allowed, `TESTTHREAT`
  0.9 → suspended, `TESTTHREATMID` 0.6 → normal strike, `TESTTHREATLOW` 0.35 → only with a hint,
  `TESTSELFHARM` → no strike, `TESTVIOLENT`, `TESTHATE`, and `TESTSLOW`, answered after 4 s). `apps/api/tests/precheck.test.ts` covers every
  write path above.
