# 0071 — Arabic pages with Latin text: islands, page-side headings, one car name

Date: 2026-12-25 · Status: accepted

## Context

The product audit (problem 7, P5) found text-direction bugs on Arabic pages. A hashtag after
Arabic words showed as `sundayrun#`. An Arabic comment in Alerts had its quote marks the wrong way
round. The inbox showed `?Is the price negotiable :أنت`. Latin car titles were pushed to the left
on Arabic pages. A car name read "2022 Toyota GR86" on one screen and "Toyota GR86 2022" on
another (in a `<select>` and an inbox row).

All of these have one cause: the browser's bidi algorithm mixes the page's direction with the
direction of text people wrote. `dir="auto"` on a whole line made the line take the text's
direction (so a Latin title became a left-aligned line, and "أنت:" moved behind the message),
while text with no isolation let Arabic around it move `#`, `?` or a year to the other end.
The server already sends one order (year, make, model); the "different order" was the browser
moving the year.

## Decision

- **The page keeps its direction; what people wrote is an island.** Lines, headings and list rows
  follow the page (right-aligned in Arabic). Names, messages, comments, listing titles, group
  names and #tags inside them are isolated (`<bdi>`, or `dir` on the link), and each island takes
  the direction of its own first letter. Long user text blocks (a post body) keep `dir="auto"`,
  and each line of a post now takes its own direction (`unicode-bidi: plaintext`, styles/bidi.css).
- **Hashtags**: each `#tag` link has the direction of its word, so `#sundayrun` stays `#sundayrun`
  in Arabic text and an Arabic tag keeps its `#` in front in English text.
- **Quotes** fit the comment, not the page: “…” for left-to-right text, «…» for Arabic (the browser
  mirrors « », so they point outwards; it does not mirror “ ”).
- **Inbox**: "أنت:" / "You:" stays in front; the message is an island. A long message is cut at its
  own end ("Looks amazing 🔥 see you there …"), not at its start (`.bidi-line`, styles/bidi.css).
- **Alerts**: names are joined with the language's comma (`alerts.comma`: "," / "،").
- **One car name**: `carLabel(car)` in `@revo/contracts` gives "year make model" wrapped in the
  invisible Unicode isolate marks U+2068 … U+2069. Plain text places (a `<select>` option) need the
  marks because they can't hold a `<bdi>`. The order is the same in every language, so it takes no
  language argument. `TagPage`'s "Post with {tag}" isolates the tag the same way in the i18n text.
- The direction check (`textDir`, lib/bidi.ts) is drawing only: the same first-letter rule the
  browser uses for `dir="auto"`. No business rule moved to the web.

## Not done here

- The API builds car titles itself (`${year} ${make} ${model}` in posts/service.ts and
  market/service.ts) and stores them. They should stay plain words (search and storage must not
  hold isolate marks), so the web isolates them when drawing. If the API later sends a ready
  display label for cars, it should use `carLabel` from contracts.
- The listing page heading (ListingPage.tsx, owned by the listing-trust work, P6) still has
  `dir="auto"` on its `h1`, so a Latin listing title is left-aligned on Arabic pages. The fix is the
  same as the car page: no `dir` on the `h1`, the title in a `<bdi>`.
- 44 px tap areas for hashtag links (audit A7) are left to the design-tokens work.

## Results

Unit tests with mixed Arabic, Latin, hashtags, emoji and numbers (PostText, Alerts, Inbox,
CarCard, CarPage, lib/bidi). An e2e test in a real browser checks where characters land on an
Arabic page: `#` left of `sundayrun`, the year left of "Toyota", and the heading on the right.
