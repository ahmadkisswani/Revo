# 0070 — Bigger bad-word lists in 12 languages

Date: 2026-12-25 · Status: accepted

## Context

Before a post, comment or message goes live, the moderation Worker checks the text: first a free,
instant word list, then the AI (ADR 0066). The word list was English (the `obscenity` package) and
about 20 Arabic words. Revo's people also write in Arabizi (Arabic in Latin letters), French,
German, Spanish, Turkish, Persian, Urdu, Hindi, Russian, Italian and Portuguese, and the AI has a
daily free limit, so after the limit only the word list runs.

Big public lists cause false positives (the "Scunthorpe problem"): a word that is bad in one
language is normal in another, or is a car word, or is a name.

## Decision

**New module `apps/moderation/src/wordlists/`**: `data.ts` (the words) and `index.ts` (a small
matcher, no dependencies). `findListedWord(text)` returns the most serious listed word,
`{ word, lang, severity, category, aimed }`, or null.

- **12 languages**: ar (with Arabizi), en, fr, de, es, tr, fa, ur, hi, ru, it, pt — about 830
  entries. These are the languages Revo's people write in (Middle East first, then the big car
  cultures). More languages means more cross-language false positives, so we did not take all
  of LDNOOBW's 30 languages.
- **Each entry has a severity** (`mild` / `strong`) **and a category** (`profanity`, `sexual`,
  `slur`, `insult`).
- **Whole words and phrases only**, never parts of a word. So the letters of an insult inside
  عبدالله or "Scunthorpe" never match.
- **Matching form** (`normalizeForList`): lowercase; أ إ آ ٱ → ا, ة → ه, ى/ی → ي, ک → ك, Urdu
  ہ ھ → ه, ے → ي (the same Arabic folds as explore topics); vowel marks and the stretching mark
  (ـ) removed; ß → ss, ё → е, the Turkish dotted İ → i; invisible characters (zero-width
  spaces and joiners, the soft hyphen, direction marks) removed.
- **Common tricks**: letters held down ("fuuuck", "شرمووووط"); single letters split by spaces,
  dots, dashes or stars ("f.u.c.k", "ش ر م و ط"); dots inside a word ("ش.رموط"); a star stands
  for one hidden letter, at most two, in words of 4+ letters ("sh*t" → shit, "c*nt"); when the
  letters could make several listed words, the mildest is taken ("s**t" is shit, not slut), and
  between equals the English one ("f*ck" is fuck, not German fick); "a*k" and "n*m" stay unread; Cyrillic look-alike letters mixed
  into a Latin word ("fuсk" with a Cyrillic с), and the other way round; leetspeak digits in Latin words of 4+ characters ("b1tch"); Arabizi words with 3/7/5/2 are
  listed as they are written ("3ars", "a7a"), so a 3 is not read as an "e" there.
- **Arabic prefixes**: و, يا, ال, وال, يال can be joined to a word of 3+ letters. Two-letter words
  (كس, زب) only lose يا and ال — never و, ب or ل — because بكس is a pickup truck and وكس is a loss.
- **Persian and Urdu**: there کس means "person" ("هیچ کس", "یہ کس کی گاڑی ہے"), so a bare كس is
  not counted when a word within three words of it (or the word itself, typed with Persian ک)
  has Persian or Urdu letters (پ چ ژ گ ک ی ہ ھ ے …). Persian phrases
  like "کس ننت" still count.
- **Aimed**: a word is said to someone only when "you" is **right before** it, or with a short
  verb (are, r, is, es, est, é) and/or one linking word (a, an, absolute, de, d', ein, un, bir,
  واحد …) between: "you are an idiot", "you're a moron", "you absolute idiot", "du bist ein
  Vollidiot", "espèce d'idiot", "eres un cabrón". Or it is joined to يا ("ياحمار"). The "you" words are يا, انت…, enta/inta, you, you're, bist, tu, toi, eres,
  você, sen, ulan, ты, вы, شما, tum, तू, तुम. Words that are also common in another language are
  left out: du (French), ya (Spanish), u, sei, seu, sua, تو (Arabic "just now"). So "Did you see
  that dumb question" and "تو شفت كلب" pass.
- **Aimed-only words**: a group can be `aimedOnly`. All mild insults are ("السيارة غبية" is about
  a car, "يا غبي" is not), and so is نيك, which is also the name Nick ("نيك لاودا"). Insults that
  name the person's family (`selfAimed`) are aimed by themselves, so they stop a post: "يلعن ابوك",
  "ابن كلب", "يلعن امك", "ابن الكلب".
- **Soft words stay with the AI** (ADR 0066): حيوان, كلب, واطي (and Arabizi 7ayawan, kalb, wati) are
  praise among drivers as often as insults ("يا حيوان على هالصوت", "يا كلب شو بتدرفت"), so they
  are not in the lists; `insultHint` in words.ts passes them to the AI. حمار before الشغل / شغل is
  the workhorse idiom ("يا حمار الشغل") and does not count; other حمار said to someone does.

**How the moderation check uses it** (in `words.ts` → `wordProblem`, after the old list and
ADR 0066's own Arabic insults; the soft-word hint path is unchanged):

| What matched                                           | Result                                  |
| ------------------------------------------------------ | --------------------------------------- |
| strong word (any category)                             | blocked, `"words"` (normal strike)      |
| mild insult, aimed at someone                          | blocked, `"harassment"` (normal strike) |
| mild profanity / sexual word ("shit", "damn", "boobs") | not blocked by the list; the AI decides |

Slurs are **not** mapped to `"hate"` by the list alone: `"hate"` gives an immediate suspension,
and one word without context is not enough for that. The AI can still decide `"hate"`.

**This complements the AI**: the list is free, instant, works when the AI's daily share is used
up, and catches the words the AI sometimes lets through in Arabic dialects. The AI sees meaning
(bullying with no bad words, threats, hate), which a list never can.

## Sources and licences

Only permissive data is shipped; credits and licence texts are in `THIRD-PARTY-NOTICES.md`.

- **LDNOOBW** ("List of Dirty, Naughty, Obscene, and Otherwise Bad Words", Shutterstock),
  **CC-BY-4.0**. Same data as the npm package `naughty-words`. It is made for image-search
  autocomplete, so it is full of medical and neutral words; we kept fewer than half.
- **ASammour/bad-words-AR** (MIT) and **uxbertlabs/arabic_bad_dirty_word_filter_list** (MIT):
  Arabic dialect words.
- **Revo's own** words: Arabizi, Urdu, Devanagari Hindi, more Russian and Turkish forms, common
  spellings.
- **Not shipped**: OSACT 2020 / OffensEval 2020 Arabic (Mubarak et al.), L-HSAB (Mulki et al.) and
  OLID (English) have no licence or a research-only one. We used them only on a developer machine
  to measure (`tests/wordlists-measure.test.ts`, skipped unless `WORDLIST_EVAL_DIR` is set). The
  Mubarak 2017 obscene word list is not on GitHub or npm, so we did not use it. The
  ASU_OPTO swear-word list is GPL-3.0, so we did not use it either.

## What we removed, and why

Every removal is in a test (`never lists a word that was removed on purpose`).

- **Car words**: tranny (transmission), hooker (Hooker Headers), escort (Ford Escort), porn ("car
  porn"), cock (cockpit, stopcock), retard (ignition timing), pédale, pompa (pump), sega (saw),
  rosette (badge), قضيب (anti-roll bar), مبادل (heat exchanger), واطي (a lowered car), شاذ (an
  "abnormal" engine noise), اير (air filter).
- **Normal words in another language**: bitte (German "please"), con (Spanish "with"), negro
  (Spanish/Portuguese "black"), am (English), sik ("sick"), lan (LAN), mal, top, gol, suka
  (Malay "like"), hui/huy (Chinese, Vietnamese names), paki (Filipino "please"), Kuss (German
  "kiss"), bc/mc, sega, cul (cul-de-sac), لن ("will not"), كون / كوني (Persian کون folds to the
  Arabic word "to be"), كونت, كير (bellows, in a famous hadith), سوپر ("super"), نكت (jokes).
- **Names**: Dick, Randi, Lund, Lauda, Amina, Depp, Penner, Cumming, Ayre, فرج (Faraj), كيري
  (Kerry), حلمه ("his dream", also حلمة), بزاز (the family name البزاز).
- **Removed after review of #116**: pede (Portuguese "asks", Italian "foot"; pédé stays), cono
  (Spanish "cone"), manyak (Turkish "maniac"), خول (also "gave power to"; the AI still sees it),
  عرصه (courtyard), wichsen (to polish a car), jerk ("a jerk when shifting"), short forms that are
  also other things (fdp, hdp, fck, spic). bâtard (also a bread) is a mild insult and foutre is
  mild.
- **Ambiguous or news words**: sex, sexy, nude, rape, drugs, Nazi, murder, قواد (also "commanders"),
  حرامي (thief), اغتصاب, ثدي, لحس, مص, زبر, وسخ, mild words like crazy (مجنون) and beast (وحش).

## How to add or remove a word

1. Edit `apps/moderation/src/wordlists/data.ts`: put the word in the group with the right language,
   severity, category and source (`revo` for our own). Write it in matching form (lowercase,
   Arabic folds); the data test tells you if it is not.
2. Think about the false positives: is it a car word, a name, or a normal word in another
   language? If yes, don't add it, or add a longer phrase instead ("kos omak", not "kos").
3. If a word was removed on purpose, it is in the removal test; adding it back needs a reason
   written here.
4. Run `npx vitest run` in `apps/moderation`: the car-talk corpus (over 10,000 texts) must still
   pass, and the new word should be in a "catches" example.

## False-positive policy

- When in doubt, leave a word out: a missed word still goes to the AI, but a blocked car post is a
  real person stopped for nothing.
- Strong words block; mild words never block alone; a mild insult blocks only when said to someone.
- The clean corpus test fails on any block. The research numbers below are re-measured when the
  lists change a lot.

## Results

- **Sizes**: ar 158 (with Arabizi), en 107, fr 58, de 45, es 50, tr 60, fa 39, ur 47, hi 82,
  ru 109, it 41, pt 36 — 832 entries. Bundle: about 27 kB minified, 7 kB gzip.
- **Car talk**: 0 of 10,819 clean texts blocked (test fixtures, demo seed, and generated
  Arabic/English car sentences).
- **Offensive examples**: all 75 caught (5–15 per language).
- **Speed**: 10,000 checks well under 1 second (test bound).
- **Research datasets** (a tweet "flagged" = it would be blocked):

| Dataset                   | Old list: recall / precision | New lists: recall / precision | Clean tweets flagged |
| ------------------------- | ---------------------------- | ----------------------------- | -------------------- |
| OSACT 2020 Arabic (8,000) | 7.1% / 99.1%                 | 21.0% / 96.3%                 | 13 of 6,411 (0.20%)  |
| L-HSAB Levantine (5,846)  | 0.9% / 100%                  | 9.9% / 99.1%                  | 2 of 3,650 (0.05%)   |
| OLID English (13,240)     | 27.0% / 81.2% (obscenity)    | 12.5% / 89.6%                 | 64 of 8,840 (0.72%)  |

Recall is low on purpose: most "offensive" tweets in these sets have no bad word at all (they are
rude or hateful in meaning), and those are the AI's job. Almost all Arabic "clean" hits are
insults said to someone that the annotators marked clean (film quotes like "تاني يا زكي يا تافه",
or "don't say يا حمار" sayings). English is still mostly caught by `obscenity`; both run.
