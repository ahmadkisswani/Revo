# 0060. Explore: a post's topics are worked out when it is saved

Status: accepted (changes how ADR 0059 matches topics; the words stay the same)

## Context

After ADR 0059, choosing a topic chip (JDM, Mods, ...) was about 100× slower than "All". The SQL
folded each post's text with 28 nested `replace()` calls, and SQLite did that again for every
topic word on every post in the 14- or 30-day window. On 50,000 posts a topic took many seconds
(table below). On D1 this hits time limits and keeps the posts database busy. The query also bound
71 of D1's 100 values.

We first tried what the review suggested: save the folded text in a column and match
`match_text LIKE '%word%'` with no folding in SQL. It was still too slow, because the cost is
"posts × topic words × text length". With the Arabic prefixes below, JDM has 51 patterns, and every
form we tried (LIKE, `instr`, a list of ORs, a materialized list) took 1.6–2.0 s on 28,000 posts.
A saved list of topic ids took 4 ms.

## Decision

**Topics are worked out in the service when a post is made or edited, and saved with the post.**

- Two new nullable columns (posts migration `0013_post_topics.sql`, additive):
  `posts.topic_ids` (for example `" jdm mods "`, with a space at both ends, or `" "` for none) and
  `posts.topics_version`.
- `topicsOf(body, carTitle)` in `posts/explore.ts` uses the same rules as before (tags, words
  anywhere, whole words) on the folded text, in TypeScript. It runs when a post is made
  (`createPost`), edited (`updatePost`), auto-made for a new car, or shared into a group. The SQL
  for saving is in `posts/repository.ts`.
- The Explore query matches `p.topic_ids LIKE '% jdm %'` (one value) or the post's tags (the
  existing `post_tags` subquery). No text is matched in SQL. The topic query binds 15 values (18 with a cursor).
- Deleting an account clears `topic_ids` together with the body.

**Old posts and changed words.** `TOPICS_VERSION` (in `explore-topics.ts`) says which version of
the rules made a post's topics. `refillPostTopics(env, budgetMs)` works out topics again for
posts with no version (made before this ADR) and posts with an older version. It goes newest
first, in small D1 batches (50 posts), at most 20 batches (1,000 posts) per run, and stops when its
time budget is used up. It finds those posts with its own partial index
(`idx_posts_topics_todo`), so when nothing waits it reads nothing. It never writes over topics an
edit saved in the meantime. The 5-minute cron calls it as one job in its job list (the cron
change is in the agent `cron`'s PR; whoever merges second adds the one line).

Until a post is done, it still matches topics by its hashtags, and it shows under "All" as
before. We chose this over folding in SQL for old rows, because that slow path is what we are
removing. With about 1,000 posts every 5 minutes, the last 30 days (all Explore uses) are done
soon after deploy.

When you change a topic word, a fold or a prefix, raise `TOPICS_VERSION`. A test hashes what the
rules produce and fails if that changes without a new version, so this can't be forgotten (see
"Amendment" below for how).

**Arabic prefixes.** Whole words now also match with و / ب / ل / ال / وال / بال / لل joined to
the front (`WHOLE_WORD_PREFIXES`, one list): فحص matches وفحص, بالفحص, للفحص; بنز matches والبنز.
A word already written with ال gets only وال / بال / لل. بنزين still never matches Mercedes:
whole words need a space after them.

**More folds.** Arabic short vowel marks (tashkeel) are removed, Persian-keyboard ی / ک become
ي / ك, and emoji become a space ("m3🔥" matches m3). Before this, folds ran in SQL, so each one
cost time; now they run once per post.

**Web.** Trending tags and People to follow now also show while Explore loads and when it fails.
They come from their own API calls, so they don't need the grid. The Explore column is now
`minmax(0, 1fr)`: before, these sideways-scrolling rows made the page wider than the phone when
they sat outside the photo grid (this already happened when a topic had no photos).
Screenshots: `docs/screenshots/explore-fast-failed-en.png`, `-failed-ar.png`, `-loading-en.png`.

## Speed

Node's SQLite with the posts migrations, 50,000 posts over 54 days, text that matches no topic
(the usual case), first page (so a quiet topic also runs the 30-day fallback):

| topic                            | before (ADR 0059) | after (this ADR) |
| -------------------------------- | ----------------- | ---------------- |
| All                              | 47 ms             | 37 ms            |
| Mods                             | 14.1 s            | 64 ms            |
| JDM                              | 25.9 s            | 42 ms            |
| Maintenance                      | 9.5 s             | 34 ms            |
| Electric                         | 9.9 s             | 42 ms            |
| values bound (topic, first page) | 71                | 15               |

## Consequences

- Tests (`apps/api/tests/explore-rank.test.ts`): topics worked out at save time; SQLite's own
  program for the topic query has no `replace()` and only one LIKE; the query binds ≤ 100 values;
  50,000 posts stay under a generous 1.5 s per topic; the refill (newest first, small batches,
  new versions, never over an edit) and its index plan; the version guard; the Arabic prefixes,
  tashkeel, Persian letters and emoji. `explore.test.ts` checks over HTTP that an edit changes a
  post's topics. `Explore.test.tsx` checks the rows while loading and after a 500.
- A topic word change shows on old posts only after the refill reaches them (minutes for the last
  30 days).
- Known choices that catch some posts not about the topic (Ahmad's choice, accepted):
  Maintenance has "service" as a whole word and "تخمين" anywhere (it also means "a guess");
  Electric has كهربا / الكهربا, which also catch electricity-bill or power-cut posts. Plain بنزين
  (petrol) is in no topic.
- Edges of the Explore order, accepted: when the last 14 days give **exactly** 24 posts (one full
  page), there is no 30-day fallback and no next page, so the scroll ends there even if older
  posts exist. If you follow or unfollow someone in the middle of a scroll, their posts' score
  changes (the ×1.25 boost) between pages, so one of them can show twice or be skipped.
- The report lookup now types a post's body as `string | null` (photo-only posts have none).

## Amendment (after the review of #106): version 2

**The version guard hashes results, not source code.** The first guard hashed the word lists and
`normalizeText.toString()`. That text only names its regexes, and it left out `wholeWordForms`
and `topicsOf`, so a change there (a narrower vowel range, turning off the prefix forms) passed
without a new version. Now the test hashes three things the rules produce:

- `normalizeText` of every character in ASCII, Latin-1, Arabic, Arabic Supplement, the Unicode
  space and punctuation block, the ideographic space and the BOM, plus a few emoji. These blocks
  are fully assigned in all Unicode versions Node 22 ships, so a Node update doesn't change the hash.
- `TOPIC_MATCHERS` (now exported): every topic's tags, words and whole words with every prefix form.
- `topicsOf()` for about 70 fixed sample texts (all the match / no-match test texts and a few more),
  as body and as car title.

We checked it by breaking the code on purpose: narrowing the vowel range, turning off the prefix
forms, dropping one prefix, no longer removing invisible marks, and ignoring the car title each
make the guard (and usually other tests) fail.

**Unicode spaces and marks.** A whole word next to a no-break space (U+00A0), "…" or an RLM
(U+200F, which phones often add to Arabic text) did not match: only ASCII and a few Arabic marks
were spaces. Now `normalizeText` removes every invisible format mark (`\p{Cf}`: RLM, LRM, ZWNJ,
ZWJ, BOM) and turns every Unicode space (`\p{Z}`), punctuation mark (`\p{P}`), line break and emoji
(with flags, skin tones and variation marks) into a space. The list of single marks in `TEXT_FOLDS`
is gone; it now only holds the letter folds. Symbols such as `+` or `$` are not punctuation and stay.
Removing ZWNJ joins the two sides (it is used inside Persian words, so that is right for them).

`TOPICS_VERSION` is now **2**, so the cron works out the topics of saved posts again.

**The refill only does posts Explore can show.** Nothing but Explore reads `topic_ids` (we checked:
only the Explore query and the code that saves it), and Explore never looks back more than
`fallbackWindowDays` (30 days). So the refill now only does posts made in the last 30 days
(`created_at >= now − 30 days`). Older posts keep their old topics or none, and they are never read:
both halves of the query seek `idx_posts_topics_todo` by version and date (the older versions are
one bound JSON list, `topics_version IN (SELECT value FROM json_each(?))`), and a test checks the
plan has no table scan and no sort. **If topic_ids is ever used for something that reaches further
back (a topic page, search by topic, a longer Explore window), remove this limit first**, so the
refill fills those older posts too.

**Never onto a deleted post.** `saveTopics` now also checks `deleted_at IS NULL`. Before, if an
account was erased between the refill reading a post and saving its batch, the batch wrote topics
(worked out from the erased text) onto the erased row.

**Words.** Electric now also has `كهربائي` ("electric", masculine, as in محرك كهربائي) next to
`كهربائيه`. Both are "words anywhere", so they also catch "مشكلة كهربائية" (an electrical problem
in any car): accepted, like كهربا.

**Trade-off we accept: بنيسان.** نيسان is a whole word and gets the prefix forms, so `بنيسان` ("in
April", the most common way to write it) and `لنيسان` ("until April") match JDM too. We keep it:
people write the car the same way (بنيسان باترول), and Ahmad chose نيسان as a whole word in ADR 0059.

The migration comment on `idx_posts_topics_todo` is corrected: the index holds every live post at
every version (it is not small once all are filled), and it is one more index to update when a post
is made. Searching it stays cheap.
