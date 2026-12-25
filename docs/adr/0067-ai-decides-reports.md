# 0067. The AI decides every report and appeal

Status: accepted. Replaces the admin queue of ADR 0031 and the "admin decides the rest" part of
ADR 0046.

## Context

Ahmad: "Let the AI take the decision based on the level of the action, e.g. repeated bullying can
disable the account. Don't let the admin do it manually." Before this, the AI only removed what it
was sure about, and everything else waited in a queue for an admin (Remove / It's fine / Suspend,
and Lift / Keep for appeals). With more people, a queue does not scale, decisions differ between
admins, and nobody can see why a decision was made.

## Decision

Every report and every appeal gets a decision from the AI, with fixed rules written below. The rules
live in the moderation Worker (`apps/moderation/src/rules.ts`, pure functions with their own tests);
all SQL is in `apps/moderation/src/repository.ts`. The API only takes content down and brings it back
(it owns the posts, listings, groups and chats), and passes the owner's account age.

### Step 1: what is wrong with it

The text is read by the moderation model (OpenAI omni-moderation, ADR 0046) and Revo's word list.
"Sure" means a score of at least 0.5; "very sure" at least 0.8. Photos and voice were checked when
sent, so a photo-only thing has no text to judge.

| Found                                                                                                                 | Level    | Category                       |
| --------------------------------------------------------------------------------------------------------------------- | -------- | ------------------------------ |
| `sexual/minors`, sure                                                                                                 | zero     | child                          |
| `hate`, `hate/threatening`, `harassment/threatening`, `sexual`, `violence/graphic`, `illicit/violent`, sure           | severe   | hate, threat, sexual, violence |
| Revo's word list                                                                                                      | normal   | words                          |
| What people reported, and the model agrees, sure (harassment → `harassment`, violence → `violence`, scam → `illicit`) | normal   | harassment, violence, scam     |
| `harassment` very sure, whatever reason was given                                                                     | normal   | harassment                     |
| `self-harm/instructions`, sure                                                                                        | help     | removed, never punished (R10)  |
| `self-harm`, `self-harm/intent`                                                                                       | care     | never punished (R9)            |
| Spam / scam / other, the model sees nothing: see R6 and R7                                                            | cautious | spam, scam                     |
| Nothing (or not sure)                                                                                                 | —        | no action (R8)                 |

Plain `violence` only counts when people reported violence: crash talk is normal on a car app.

### Step 2: what the account gets

"Strikes" are all strikes in the last 30 days (also the ones from posting, ADR 0016/0066).
"Suspensions" are past suspensions that were not lifted by an accepted appeal.

| Rule                | When                                                                                                                                                 | Content | Account                                                       |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------- | ------------------------------------------------------------- |
| R0-protected        | The owner is the super admin (ADR 0048)                                                                                                              | kept    | nothing (written in the log)                                  |
| R1-child            | zero level                                                                                                                                           | removed | ban                                                           |
| R2-severe           | severe level                                                                                                                                         | removed | suspension: 7 days, then 30, then ban                         |
| R3-first            | normal, first strike in 30 days                                                                                                                      | removed | strike                                                        |
| R3-second           | normal, second in 30 days                                                                                                                            | removed | warning                                                       |
| R4-repeat           | normal, third or more in 30 days                                                                                                                     | removed | suspension: 7 days, then 30, then ban                         |
| R5-after-suspension | normal or severe, within 90 days after a suspension ended                                                                                            | removed | ban                                                           |
| R6-new-account      | spam/scam the model can't see, 3+ different people reported it, account younger than 7 days                                                          | removed | strike (then the normal ladder)                               |
| R7-pattern          | spam/scam the model can't see, 2+ people reported it, and 3+ of the owner's things were each reported as spam/scam by 2+ different people in 30 days | removed | strike; at most a warning for accounts older than 30 days     |
| R8-nothing          | nothing found                                                                                                                                        | kept    | nothing                                                       |
| R9-care             | someone says they are struggling                                                                                                                     | kept    | nothing                                                       |
| R10-instructions    | self-harm instructions                                                                                                                               | removed | nothing: no strike, no suspension (as when posting, ADR 0066) |

- **Reports alone never take anything down.** Clean content reported by 50 people stays (R8). The
  spam rules need a second, independent signal: a brand-new account (R6) or a pattern across several
  different things (R7). A spam strike can't suspend an older account by itself (at most a warning),
  so a group of friends can't get someone suspended by reporting them.
- **Self-harm instructions** (R10) are taken down so nobody follows them, but the person gets no
  strike and no suspension, the same as when posting (ADR 0066). Revo has no channel yet to send
  them the caring help message from ADR 0066 (911 in Jordan, talk to someone you trust) after a
  report; that comes with account notices. Someone saying they are struggling (R9) is kept as it is.
- A reported **person** is never removed; the account gets the strike, warning or suspension.
- Removing: a post or comment is deleted, a listing closed, a group hidden, a message replaced with
  "removed" (its media stays private for evidence), as in ADR 0031.

### Appeals

A suspended person sends one appeal at a time (as before). The AI answers it right away (and the
cron retries if the model was down):

| Rule            | When                                                                                                              | Answer                                                                               |
| --------------- | ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| A1-abusive      | The appeal itself has bad words, bullying, hate or threats                                                        | rejected                                                                             |
| A2-mistake      | The content that caused the suspension, checked again with the same table and the reason people gave, is fine now | accepted: suspension and the mistaken strikes removed; listings and groups come back |
| A3-confirmed    | Checked again, still a problem                                                                                    | rejected                                                                             |
| A4-cannot-check | It was a photo or a spam decision (nothing to read again)                                                         | rejected                                                                             |
| A0-ended        | There is no running suspension                                                                                    | rejected                                                                             |

The moderation model can't weigh arguments, so the person's text is used to reject abusive appeals
only; the content itself decides. A deleted post or comment can't be brought back (it is gone); a
removed message stays "removed". An appeal against a suspension the super admin made by hand is left
for the super admin.

### No manual case work

- The admin reports page is a read-only log of the AI's decisions: what, why (rule and sentence),
  category, scores, how many people reported, and who.
- Normal admins can't act on cases. `POST /admin/reports/decide`, `/admin/suspend` and
  `/admin/appeals/:id` now need the super admin (403 for admins), and are only for emergencies.
- The super admin can reverse one AI decision: `POST /api/v1/admin/decisions/:id/undo` (its strike and
  its warning or suspension are removed; a listing or group comes back). In the app it is hidden
  behind an "Emergency undo" switch at the bottom of the page. 404 for an unknown decision, 409 when
  there is nothing to reverse or it was already reversed.
- Everything the super admin does by hand is written in the same log (rules E1–E3, U1).

### The decision log

New table `decisions` in the moderation database (migration 0005, additive), append-only: source
(report, appeal, admin, undo), kind, target, owner, reason, category, outcome (removed, strike,
warned, suspended, banned, no_action, accepted, rejected, undone), content, account, until, rule,
why, flags, scores, reporters, reported_at, decided_at, by, undoes, strike_id, action_id. The
Behaviour page (ADR 0068) reads it for statistics. An undo, or an accepted appeal, is a new row pointing at the one it
reverses.

### Safe retries

The moderation Worker decides first and writes nothing; the API takes the content down; then one
D1 batch writes the strike, the warning or suspension, the decision and the closed reports, and
only while the reports are still open. A failure anywhere means the thing is decided again on the
next run; two runs at once, or a retry, give one strike, never two. `checkReported(env, deadline)`
stops between items when the cron's time is up (ADR 0064).

## Consequences

- No queue to read; the same rules for everyone; every decision explained and reversible by the
  super admin.
- About one model call per reported thing and one or more per appeal; the moderation model is free.
- The person is not told about a strike or warning from a report yet (they see a suspension in the
  banner). A notice can come with the account notifications work.
- Tests: `apps/moderation/tests/rules.test.ts` (the table), `apps/moderation/tests/decide.test.ts`
  (database, retries, appeals, undo, on Node's SQLite), `apps/api/tests/report-checks.test.ts` (end
  to end with a fake model whose words a test "arms"), `apps/api/tests/ai-decide-run.test.ts` (order
  and deadline of a run).
