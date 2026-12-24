# 0055. The server groups alerts and puts them in day sections

Status: accepted

## Context

ADR 0054 left one big rule in the web app: `pages/Alerts.tsx` folded likes on the same post and
all follows into one row (at most 50 per row), and split the list into "New / Today / This week /
Earlier" with the phone's own clock and time zone. A phone app would have to copy that, and the
folding only saw the pages already loaded.

## Decision

**New endpoint, old one kept.** `GET /api/v1/alerts/sections?cursor=` returns

```
{ sections: [{ key: "new" | "today" | "week" | "earlier",
               groups: [{ key, kind, actors (newest first, max 3, with avatarUrl), count, postId,
                          group, snippet (only for one alert), latestAt, unread,
                          target: { type: "post" | "group" | "person" | "followers", id } }] }],
  nextCursor, timeZone }
```

`GET /api/v1/alerts` (the flat list) is unchanged, so older apps keep working.

**Time zone: a header on every request.** The app sends `X-Revo-TZ: Asia/Amman` (an IANA name)
on every API call (`TIME_ZONE_HEADER` in contracts). For a phone app this is the cleanest: the HTTP
client sets it once, it is not mixed into every URL, and any future endpoint that needs "today"
(chat day lines, reminders) gets it for free. The web app's `api()` sends it too. The value must be
a short IANA name the runtime knows (`isTimeZone`); missing or unknown means UTC, so a strange
phone setting never breaks the list. The answer says which zone was used (`timeZone`).

**Rules in the alerts Worker's service, SQL in its repository.** `apps/alerts/src/service.ts`
holds the rules as data: which kinds fold by post (`like`) and all together (`follow`), 50 alerts
per row, "this week" = the 6 days before today, where a row links to, and the start of a local day
in the zone (summer time included). `apps/alerts/src/repository.ts` (new) has every query of the
service: it puts the rows in the sections and groups the service describes, with one SQL query
(window functions). The API route only reads the header, calls the Worker and adds profile photos.

**Paging that never splits a group.** Groups are ordered by section, then their newest alert,
then their key. The cursor is a place in that order, plus two things fixed when the first page was
read: `asOf` (the moment) and the time zone. Every page counts with the same `asOf`, so:

- alerts that arrive later do not shift the pages (they show on the next refresh);
- "new" means "not read at `asOf`": the app marks everything read right after page 1, and page 2
  still shows its unread ones under "New", like before;
- the day bounds do not move at midnight while you scroll.

A group holds all its alerts in that section, wherever they fall in time, so it is whole on one page
and never comes back on another. A page may end in the middle of a section; the next page starts
with the same section key and the app adds its rows to it.

## Consequences

- `pages/Alerts.tsx` only draws: no folding, no day maths, no link rules. `dayGroup` is gone from
  `lib/time.ts`.
- Folding now covers the whole list, not only the loaded pages: all likes on one post inside one
  section are one row, even when the section is longer than a page.
- Each page reads all of a person's alerts once in SQL (indexed by recipient) to make the groups.
  Alerts are small rows and are not many per person today; if a person ever has very many, the
  next step is to keep a fold key column or to stop at a time limit.
- The day sections follow summer time changes (the web used fixed 24-hour days).
- Looks the same: `docs/screenshots/alerts-server-{before,after}-{phone-en,phone-ar,desktop}.png`,
  taken on the same data with the web app of `main` and of this change: the pictures are the same
  pixels. One like is at 22:30 UTC yesterday, which is after midnight in Amman, so it is under
  "Today" in both.
- Tests: `apps/api/tests/alert-sections.test.ts` (folding, the 50 limit, sections in Amman, UTC and
  Los Angeles, start of day with summer time, "new" kept on later pages, paging with page sizes 1–30
  never splitting or repeating, a bad cursor, the old flat list), `alerts.test.ts` (the endpoint,
  the header, unknown zones), `pages/Alerts.test.tsx`.
