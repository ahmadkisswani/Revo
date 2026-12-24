# 0059. Explore: grid first, discovery, better topic words

Status: accepted (changes parts of 0050). How topics are matched was changed by ADR 0060.

## Context

Explore (ADR 0050) worked, but it did not feel like Instagram's: trending tags and people to
follow came before the photos, your own posts showed up, and posts from people you already follow
filled the grid. Some topic words also matched too much ("بنز" inside "بنزين", petrol), and common
Arabic spellings were missing.

## Decision

### Search page (web)

- Before you type, Explore comes first, right under the search box: topic chips, then the grid.
- Trending tags and people to follow are full-width rows inside the grid: Trending after 12 photos,
  People to follow after 24. 12 is full rows on phones (4 × 3) and on desktop (3 × 4). With fewer
  photos they come after the grid; with no photos they still show. They are not put under the
  whole grid, because the grid loads more by itself as you scroll, so the bottom never comes.
- The "type at least 2 letters" hint shows only once you start typing.

### What shows and the order (server)

- **Your own posts never show** (`author_id <> viewer`).
- **People you follow stay in**, so a small app is not empty, but a post from someone you don't
  follow gets its score × **1.25**:
  `score = (1 + likes + 2 × comments) / (age in hours + 12) × (1.25 if you don't follow the author)`.
  So a followed post needs 25% more score to come first: with equal likes and age the stranger
  wins, but a clearly more popular followed post (e.g. 20 likes against 2) still wins. 1.25 is
  small on purpose: discovery first, without hiding good posts from friends.
- **Fallback window:** when the last 14 days give less than one full first page, the server looks
  back **30 days** instead. The window is chosen on the first page and kept in the cursor, so all
  pages of one scroll use the same window (no repeats or gaps). Old cursors without a window mean
  14 days. The rule and numbers live in `EXPLORE_RULE` (`posts/explore.ts`).

### Topic words (server, `posts/explore-topics.ts`)

- Text (body + car title) is **folded** before matching, the same way for posts and for topic
  words (first in SQL with nested `replace`; since ADR 0060 in the service, once, when a post is
  saved): marks like `# _ - . , ، ؟` become spaces; `أ إ آ` → `ا`, `ة` → `ه`,
  `ى` → `ي`; tatweel is removed. So one word covers "حلبة/حلبه", "أوف رود/اوف رود", "#بي_ام".
- Three lists per topic:
  - `tags`: exact hashtags (indexed, fast).
  - `words`: long, clear words that may sit inside other words ("تعديل" also finds "تعديلات",
    "كلاسيك" finds "كلاسيكية").
  - `wholeWords`: short or common words that must stand alone ("بنز", "بي ام", "amg", "gtr",
    "track", "stance", "exhaust"), so "بنزين", "عربي امس", "distance" and "exhausted" don't match.
- "نيسان" is a **whole word** (Ahmad's review). It is also the month April, so a post about April
  may sometimes show under JDM; missing every Nissan post would be worse.
- "جيب" is **tags only**: as a plain word it is a pocket and is inside "بجيب" ("I'll bring";
  "جيب رانجلر" still matches). "معدل" means a rate ("معدل استهلاك"), so it was removed.
- Added common Jordanian/Gulf words and spellings: تعديل/تعديلات, درفت/دريفت, حلبة, كلاسيك/كلاسيكية,
  بي ام/بي إم دبليو/بيمر, مرسيدس/مارسيدس, تويوتا, لاند كروزر, أوف رود/اوفرود, رانجلر, تلميع/سيراميك/نانو,
  تجمع سيارات/لقاء سيارات/ملتقى سيارات, توربو/تيربو, اكزوز, and more.

### Code layers

SQL in `posts/repository.ts` (`exploreRows` takes the boost and the topic); the rule, weights,
fallback and topic lists in the service (`explore.ts`, `explore-topics.ts`); routes are
unchanged. No API shape change. This ADR made no database change; ADR 0060 adds two columns.

## Consequences

- Tests: `apps/api/tests/explore-rank.test.ts` runs the real SQL on Node's SQLite with a fixed
  time (own posts, the 1.25 boost, the 30-day fallback and paging, Arabic matches and words that
  must not match: بنزين is not Mercedes, petrol is no topic, بجيب is not a Jeep, معدل is not mods,
  عربي امس is not BMW); `explore.test.ts` checks own posts and Arabic over HTTP;
  `apps/web/src/components/Explore.test.tsx` checks where the rows go.
- Folding ran on each post's text for every topic word, so topic chips were about 100× slower than
  "All" (16–38 s on 50,000 posts). ADR 0060 fixes this: topics are worked out when a post is saved.
- A small app may take two queries for the first page (14 days, then 30). Later pages take one.

## Update after Ahmad's review (native speaker)

- تخميس is confirmed as drifting.
- Exhaust is written أكزوست: added with its spellings (اكزوست، اكزست، اجزوست).
- نيسان now matches Nissan as a whole word. It is also the month April in Jordan, so a post about April may sometimes show under JDM; missing every Nissan post would be worse.
- New topic **Maintenance & inspection (صيانة وفحص)**: فحص، فحص كمبيوتر، تخمين، صيانة، زيت، فرامل، بطارية.
- New topic **Electric & hybrid (كهربا وهايبرد)**: كهربا، كهرباء، هايبرد، تسلا، EV. Plain بنزين (petrol) is not a topic: almost every car runs on it.
- Every Arabic whole word also matches with "ال" ("the") in front, automatically (`wholeWordForms`): بنز → البنز, فحص → الفحص.
