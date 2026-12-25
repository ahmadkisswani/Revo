# 0067. The AI decides every report and appeal

Status: accepted. Replaces the admin queue of ADR 0031 and the "admin decides the rest" part of
ADR 0046. Revised after the review of #114 (this version is in the PR that replaces #114).

## Context

Ahmad: "Let the AI take the decision based on the level of the action, e.g. repeated bullying can
disable the account. Don't let the admin do it manually." Before this, the AI only removed what it
was sure about, and everything else waited in a queue for an admin. A queue does not scale,
decisions differ between admins, and nobody could see why a decision was made.

## Decision

Every report gets a decision from the AI with fixed rules. The rules are pure functions in
`apps/moderation/src/rules.ts` (tested on their own); all SQL is in
`apps/moderation/src/repository.ts`. The API only takes content down and brings it back (it owns
posts, listings, groups and chats) and passes what only it knows: account ages and who is the
super admin.

**One source of truth with posting (ADR 0066).** What is a problem, and how serious, comes from
`textProblem` and its `TEXT_THRESHOLDS` (`openai.ts`), the same as when something is posted. The
account ladder (`nextStep` in `rules.ts`) is also the one `standing.ts` uses for strikes at
posting time. So the same text and the same history give the same result on both paths.

### Step 1: what is wrong with it

The model is always asked, also when Revo's word list matches (a swear word must not hide a
threat). The worst of the two wins. Photos and voice were checked when sent.

| Found (thresholds from ADR 0066)                                            | Weight  |
| --------------------------------------------------------------------------- | ------- |
| `sexual/minors` flag                                                        | ban     |
| threat, model sure (`harassment/threatening` ≥ 0.85)                        | serious |
| hate (flag, or ≥ 0.7), `sexual` flag, graphic violence, weapon instructions | serious |
| threat ≥ 0.5 (lower with a threat phrase), bullying ≥ 0.85, word list       | normal  |
| reported as a scam and the model sees wrongdoing (`illicit` ≥ 0.8)          | normal  |
| self-harm instructions                                                      | none    |
| someone says they are struggling (`self-harm`, `self-harm/intent` ≥ 0.5)    | none    |

### Step 2: what happens

**The ladder (posting and reports):** 3 strikes in 30 days give a warning; another strike within 30
days of the warning suspends; a serious strike suspends at once. Suspensions grow: 3 days, then 30
days, then a ban. Strikes for text blocked at posting count too, on purpose: it is the same
behaviour, and the person was told each time.

| Rule                                | When                                                                                                                                                              | Content       | Account                                       |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- | --------------------------------------------- |
| R11-already-decided                 | already acted on, not reversed, and the text has not changed (same hash)                                                                                          | removed again | nothing more                                  |
| R0-protected                        | a problem, but the owner is the super admin (ADR 0048)                                                                                                            | kept          | nothing (logged)                              |
| R1-child                            | sexual content with a minor                                                                                                                                       | removed       | ban                                           |
| R10-instructions                    | self-harm instructions                                                                                                                                            | removed       | nothing (no strike)                           |
| R5-after-suspension                 | a problem in something MADE after a suspension ended (known time), within 90 days of the end, no suspension running                                               | removed       | ban                                           |
| R12-during-suspension               | a problem in something made before the suspension running now began (or at an unknown time)                                                                       | removed       | strike only, never a new or longer suspension |
| R2-serious                          | serious                                                                                                                                                           | removed       | the ladder, serious                           |
| R3-strike, R3-warning, R4-suspended | normal                                                                                                                                                            | removed       | the ladder                                    |
| R9-care                             | someone struggling                                                                                                                                                | kept          | nothing                                       |
| R6-new-account                      | spam/scam the model can't see, 3+ trusted reporters, owner account younger than 7 days                                                                            | removed       | strike; at most a warning                     |
| R7-pattern                          | spam/scam, 2+ trusted reporters, and 3+ OTHER things of the owner (reports not dismissed), each reported by 2+ trusted people, 5+ different trusted people in all | removed       | strike; at most a warning                     |
| R8-nothing                          | nothing found                                                                                                                                                     | kept          | nothing                                       |

- **Trusted reporter:** an account at least 7 days old. New accounts are not counted at all (they are
  the cheapest to make). This applies to the reported thing and to the owner's other spam reports.
- **Reports alone never take anything down.** Clean content stays however many people report it.
  The spam rules need a second, independent signal, and a spam strike never suspends (at most a
  warning), at any account age.
- **When it was made counts, not when it was reported.** The API saves the reported thing's
  creation time with the report (`reports.target_created_at`). R5 needs a known time after the
  suspension ended; R12 gives only a strike for things made before the current suspension began. So
  five bad comments from one evening give at most one suspension, never a ban or a longer one.
- A reported **person** is never removed: the bio is cleared (name and username stay) and the
  account gets the ladder step. R11 clears it again if the same text comes back.

### Appeals

People can appeal a running suspension (as before) or one decision (a strike or a warning) from
their standing page. One open appeal at a time; after a rejection, the next one can come 24 hours
later. The AI answers at once, and the cron retries when the model was down or its answer was
broken (never taken as "clean").

| Rule         | When                                                                                             | Answer                                                                                         |
| ------------ | ------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| A2-mistake   | the content that caused it, checked again with the same tables, is fine now (appeal not abusive) | accepted: the mistaken strikes and the warning or suspension go; listings and groups come back |
| A4-human     | a photo or spam decision (nothing to read again)                                                 | stays open for the super admin                                                                 |
| A5-human     | the AI would reject an appeal against a suspension of 30+ days or a ban                          | stays open for the super admin                                                                 |
| A1-abusive   | the appeal itself bullies, threatens, hates or swears (short suspensions and strikes)            | rejected                                                                                       |
| A3-confirmed | still a problem (short suspensions and strikes)                                                  | rejected                                                                                       |
| A0-nothing   | there is nothing running                                                                         | rejected                                                                                       |

**Why a person for A4 and A5:** GDPR Art. 22 (EU users) gives a right to human review of solely
automated decisions with real effects, and DSA Art. 20(6) asks that complaint decisions are not
taken solely by automated means. Normal admins still do no case work: only the super admin sees
these appeals (a count in `waiting.appeals`, the list in the Emergency section) and answers with
`POST /admin/appeals/:id`. An appeal against a suspension the super admin made by hand is theirs too.
Accepting an appeal about one decision reverses only that decision (its strike and its warning or
suspension), never other suspensions; an appeal can be answered once.

A2 is honest about its limit: it is the same model and the same thresholds, so it mostly catches
changed thresholds, a word-list mistake, or a reason that made a weak case look strong. The
person's text is only used to reject abusive appeals; serious cases always get a person.

### Transparency

- After every decision that does something, the owner gets a phone notice (kind `moderation`, in
  the always-on "account" group). It never says who reported.
- `GET /api/v1/people/me/standing`: the person's own decisions (outcome, rule shown as a plain
  sentence, their own text that was acted on cut to about 120 characters, date, end of a
  suspension), strikes in 30 days, what one more strike would do, and which decisions can still be
  appealed (DSA Art. 17, a statement of reasons). Settings › My account standing shows it. It never
  shows who reported.

### No manual case work

- The admin Reports page is a read-only log: what, why (rule and sentence), category, scores, how
  many trusted people reported, and who. The person and the content are separate links.
- `POST /admin/reports/decide`, `/admin/suspend`, `/admin/appeals/:id` and
  `POST /admin/decisions/:id/undo` are super admin only (403 for admins). Undo brings the content
  back first and only then writes the undo, so a failed restore can be tried again. Only listings
  and groups can come back; for a deleted post or comment, a removed message or a cleared bio the
  log does not say "restored". An undo or an
  accepted appeal does not re-check later decisions that counted the removed strike (a later
  warning stays); the super admin can undo those too.
- Everything the super admin does by hand is written in the same log (rules E1–E3, U1).

### The decision log

Table `decisions` in the moderation database (migration 0005, additive), append-only: source
(report, appeal, admin, undo), kind, target, owner, reason, category, outcome (removed, strike,
warned, suspended, banned, no_action, accepted, rejected, referred, undone), content, account, until,
rule, why, flags, scores, reporters, times, by, undoes, strike_id, action_id, text_hash. The same
migration adds `appeals.decision_id` and `appeals.ai_rule` (set when handed to the super admin). An
undo, an accepted appeal, and each report decision an accepted appeal reversed, get a row pointing
at it (`undoes`), so none keeps an Undo button. The Behaviour page (ADR 0068) reads the table. No
content text and no reporter identity are kept in it.

### Safe retries

The moderation Worker decides first and writes nothing; the API takes the content down; then one
D1 batch writes the strike, the warning or suspension, the decision and the closed reports, only
while the reports are still open. A retry, or two runs at once, give one strike, never two.
`checkReported(env, deadline)` stops between items at the cron deadline and throws at the end when
every item failed, so the cron run shows as failed.

## Consequences

- No queue to read; the same rules for posting and reports; every decision explained to the
  person and reversible by the super admin; a person looks at the serious appeals.
- About one model call per reported thing and one or more per appeal (the model is free).
- Groups are not in the search index, so a restored group needs no search update; a reopened
  listing sends one.
- Tests: `apps/moderation/tests/rules.test.ts` (the tables), `apps/moderation/tests/decide.test.ts`
  (on Node's SQLite: retries, brigading, appeals, undo, standing), `apps/api/tests/report-checks.test.ts`
  (end to end with a fake model), `apps/api/tests/ai-decide-run.test.ts` (order, notices, deadline,
  failure), and web tests for the admin log and the standing page.
