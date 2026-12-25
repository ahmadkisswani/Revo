# 0046. The AI checks reports

Status: accepted; the "an admin decides the rest" part is replaced by ADR 0067.

## Context

People report posts, comments, listings, groups, messages and accounts. An admin had to read
every report. Revo already uses OpenAI's free moderation model (omni-moderation-latest) when
something is posted (ADR 0016).

## Decision

- Every 5 minutes (the API's cron), the AI reads up to 20 open reported things it hasn't read
  yet, or that were reported again since. An admin can also run it with "Check with AI now".
- It judges the content, never the number of reports, so a crowd can't take down a clean post.
- It takes something down by itself only when it is sure:
  - content Revo always blocks (hate, sexual, child abuse, graphic violence, bad words), or
  - the model flags exactly what people reported (harassment reported as harassment, etc.).
- Then the owner gets a strike. The existing rules turn strikes into a warning, a suspension,
  and finally a ban, based on the account's history (ADR 0016). Serious content suspends at once;
  a reason-matched removal is a normal strike.
- A reported account is never removed by the AI. For a serious profile it gives a strike; an admin
  still clears the profile.
- Everything else stays open for an admin, with the AI's note: "flagged …" or "no problem found"
  (spam and scams are things the model can't judge).
- Photos and voice were already checked when sent, so media-only items aren't re-checked.
- If the model can't answer (down, no key), the item waits for the next run.
- New table `report_checks` in the moderation database (additive). Reports the AI closes show
  "ai" as who resolved them.

## Consequences

- At most ~5,700 model calls a day; the moderation endpoint is free.
- Tests use a fake model: `apps/api/tests/global-setup.ts` writes a temporary
  `apps/moderation/.dev.vars` pointing at it, and removes it after.
