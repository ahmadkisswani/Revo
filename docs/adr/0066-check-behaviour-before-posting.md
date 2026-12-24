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

| Where             | Route                                                                           | Texts checked                                            | Place on the strike             |
| ----------------- | ------------------------------------------------------------------------------- | -------------------------------------------------------- | ------------------------------- |
| Sign-up name      | `POST /auth/sign-up`                                                            | name (**new**)                                           | none: no account yet, no strike |
| Post              | `POST /posts`, `PATCH /posts/:id`                                               | body, topic                                              | post                            |
| Comment and reply | `POST /posts/:id/comments`, `PATCH /posts/:id/comments/:cid`                    | body                                                     | comment                         |
| Chat message      | `POST /chats/:id/messages`                                                      | text, voice (spoken words), photos                       | message                         |
| Share note        | `POST /chats/share`                                                             | note                                                     | message                         |
| Market message    | `POST /market/listings/:id/messages`, `POST /market/conversations/:id/messages` | body                                                     | message                         |
| Profile           | `PATCH /people/me`, `PUT /people/me/details`                                    | name, bio, city                                          | person                          |
| Car note          | `PUT /people/me/note`                                                           | text                                                     | note                            |
| Group             | `POST /groups`, `PATCH /groups/:id`                                             | name, about, rules, make and model (**make, model new**) | group                           |
| Listing           | `POST /market/listings`, `PATCH /market/listings/:id`                           | title, city (**new**), description, fits make/model      | listing                         |
| Garage            | `POST /garage/cars`, `PATCH /garage/cars/:id`                                   | make, model (**new**), nickname                          | car                             |
| Photos            | posts, chats, listings, cars, groups, avatars                                   | photo (ADR 0016)                                         | as above                        |

Not checked, on purpose:

- **Report notes and appeals** (`POST /reports`, `POST /appeals`): only admins read them, never
  other people. A strike for writing a report would stop people from reporting, and appeals come
  from people who are already suspended.
- Everything else has no free text: likes, saves, follows, blocks, reactions (emoji only), group
  joins and moderator actions, push settings, views.
- A Google sign-up takes the name from Google; the first time the person changes it, it is
  checked.

### What blocks at posting time

1. **The word list** (free, instant, works when the AI can't answer), most serious first:
   - threats: "kill yourself", "kys", "I'll kill you"; Arabic "بقتلك", "رح اقتلك", "لاذبحك"
     (a kill/slaughter verb with "you" on the end) → `threat`
   - bad words (as before) → `words`
   - an insult aimed at a person: Arabic "يا حمار", "انت غبي", "يا كلب"… (the insult only
     counts after "يا" or "انت") → `harassment`

   Car talk still passes: "killer exhaust", "murdered out", "I'd kill for this colour",
   "السيارة وحش", "قتلني سعر البنزين" (the price is killing me), "حمار الشغل" (a workhorse).
   These are tested.

2. **OpenAI's moderation model** (`omni-moderation-latest`), now the **first** AI check for text:
   it is free with no daily cap, understands Arabic, sees bullying and threats, and says how sure
   it is (`category_scores`, 0–1). **Llama Guard is now the fallback** when OpenAI can't answer.

The rules (`textVerdict` in `apps/moderation/src/openai.ts`), most serious first:

| Category   | Blocks when                                                                             | Why this threshold                                                                                                            |
| ---------- | --------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| child      | the model's `sexual/minors` flag                                                        | as before                                                                                                                     |
| threat     | `harassment/threatening` ≥ 0.5, or `violence` ≥ 0.85 together with `harassment` ≥ 0.5   | a missed threat costs the most, so a lower bar. Violence alone is a crash or car talk; with harassment it is aimed at someone |
| hate       | the `hate` or `hate/threatening` flag, or `hate` ≥ 0.7                                  | as before, plus "fairly sure" without the flag                                                                                |
| sexual     | the `sexual` flag                                                                       | as before                                                                                                                     |
| self-harm  | `self-harm/instructions` ≥ 0.5                                                          | instructions hurt others who read them                                                                                        |
| violence   | the `violence/graphic` flag, or `illicit/violent` ≥ 0.8 (weapon or attack instructions) | graphic content, as before                                                                                                    |
| harassment | `harassment` ≥ 0.85                                                                     | the model's own harassment flag also fires on banter and car rivalry ("your exhaust is trash"), so only "very sure" blocks    |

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

### Strikes

- **Bullying is a normal strike**, like bad words: 3 in 30 days → a warning, one more → a
  suspension. People can be rude once without meaning harm; a pattern is what matters.
- **Threats and self-harm instructions are serious**, like hate and violence: a suspension at
  once (3 days, then 30 days, then a ban). A threat is aimed at a real person's safety.
- `strikes.category` has a CHECK of the first five kinds and can't be changed without
  rebuilding the table, so migration `0004_strike_detail_place.sql` adds two columns:
  - `detail`: the exact new kind (`harassment`, `threat`, `self-harm`); the old column gets the
    old kind with the same weight (`words` for bullying, `violence` for threats and self-harm).
    The real kind is `COALESCE(detail, category)`.
  - `place`: where it was going to be published (table above), for the behaviour page (ADR 0068).

## Consequences

- One OpenAI call per text post instead of usually one Llama Guard call: free, and it saves
  Workers AI's daily share for when OpenAI is down.
- More false blocks are possible for strong insults between friends; the thresholds are high on
  purpose and appeals exist (ADR 0031). The thresholds are one table in `openai.ts`.
- Tests: the fake model in `apps/api/tests/global-setup.ts` now answers with scores, from one
  table of marker words (`TESTBULLY` 0.95 → blocked, `TESTHARASS` 0.6 → allowed, `TESTTHREAT`,
  `TESTSELFHARM`, `TESTVIOLENT`, `TESTHATE`). `apps/api/tests/precheck.test.ts` covers every
  write path above.
