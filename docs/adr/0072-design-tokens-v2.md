# 0072 — Design tokens v2, a solid tab bar, a light theme

Date: 2026-12-25 · Status: accepted

## Context

The product audit (December 2026, item P2) found the style files only half on tokens: 23 different
text sizes (px and rem mixed), 15 corner sizes, 68 hard-coded hex colours and 42 `rgba()`. Small
differences like these make an app look "assembled". The phone tab bar was a floating glass pill
(`backdrop-filter: blur`): text showed through it, it had icons only, and it covered the buttons of
forms. Arabic used the Latin line height, which is tight for Arabic letters and marks. Empty lists
did not match: Saved, Questions and Groups were one grey line; Garage and Inbox had icon + title +
action.

## Decision

- **One token file** (`apps/web/src/styles/tokens.css`), the only place with raw values:
  - **Text sizes: 8 steps** `--text-xs/s/m/base/l/xl/2xl/3xl` (12/13/15/16/18/22/28/36 px), plus 4
    `--text-display-*` sizes used only by the landing page. 16 px stays the body and input size
    (smaller inputs make iPhones zoom in).
  - **Corners: 4 values** `--radius-s/m/l/pill` (8/12/16/999 px). Buttons and fields = m, cards and
    sheets = l, chips and round buttons = pill.
  - **Colours are semantic names**: surfaces (`--paper`, `--paper-raised`, `--paper-high`,
    `--paper-hover`, `--bar`), text (`--ink`, `--ink-soft`, `--muted`), lines, signal orange
    (`--signal`, `--signal-hover`, `--signal-ink`, `--on-signal`, `--unread`), status (`--danger*`,
    `--success*`), washes (`--tint*`), photo overlays (`--scrim*`, `--photo-chip`, `--on-photo`),
    shadows (`--shadow-1/2`) and fixed colours that never follow the theme (number plate, QR card,
    Google's button). The old names stay, so other agents' new CSS files keep working.
  - **Line height and letter spacing as tokens**: `--leading-tight/snug/body`,
    `--tracking-tight/wide`. Arabic overrides them: line height 1.35/1.55/1.7 and no letter spacing
    (Arabic letters join).
  - **Car identity**: car names and prices use condensed Archivo (`--car-stretch`), like the landing
    page; number plates keep their own fixed colours.
  - Spacing keeps its 7 steps.
- **Every style file uses the tokens.** Values were mapped to the nearest step (for example 14 → 15,
  17 → 18, 20/24 → 22, 10 → 8, 14/18/20/24/28 px corners → 12 or 16). Orange badges now use dark
  text (`--on-signal`, as ADR 0065 planned). The QR screen is flat orange (no gradient). Hover washes
  that were black on a dark page (invisible) are `--tint`.
- **A guard**: `styles/tokens.test.ts` (web unit tests, no new dependency). In style files other
  than tokens.css it fails on hex colours, colour functions (`rgb()`, `hsl()`, `hwb()`, `lab()`,
  `lch()`, `oklab()`, `oklch()`, `color()`), any CSS colour name, text sizes that are not a
  `--text-*` token, px/rem/em sizes in the `font` shorthand and px/rem/em corner sizes. In code
  (`.ts`/`.tsx` under `apps/web/src`, not tests) it fails on colour literals; code reads a token with
  `lib/tokens.ts` (`tokenValue("--signal")`, used by the QR card drawing and the browser bar colour)
  or uses a class. Only `GoogleLogo.tsx` keeps colours (Google's brand rules). We chose a vitest test
  over stylelint: same result, no new packages, runs in the web tests that CI already runs.
- **Contrast is tested**: `styles/contrast.test.ts` reads tokens.css and checks both themes: text
  tokens on every surface 4.5:1, orange icons 3:1. Orange _words_ (hashtags, the current tab's name,
  the current desktop menu item, avatar initials) use `--signal-ink`; `--signal` is for fills, bars
  and icons. In the light theme the orange is a little deeper (`#ef4a10`, `--signal-ink` `#b23b0a`)
  so it passes on light grey. See-through tokens (soft danger, photo chips) are checked painted over
  their background. To pass on hover, dark `--muted` is a touch lighter (`#94989f`) and light
  `--paper-hover` a touch lighter (`#e4e1db`).
- **Solid tab bar on phones**: full width, `--bar` background with a top hairline, icon + short
  name under it, the current tab orange with a short bar on top. No blur anywhere except the
  backdrops of full-screen sheets (message actions, peek). The landing top bar is solid too.
- **The tab bar hides on form screens and in conversations** (`layouts/tabs.ts`): new post, new
  listing, add car, new group, edit group, edit profile, about you, and chats. They are listed one by
  one, so a page like `/tags/new` keeps its tab bar. The computer side menu stays.
- **Light theme**: the same token names with light values (`:root[data-theme="light"]`). Dark stays
  the default (it is Revo's look). Settings → Appearance: Dark / Light / Same as my phone. The choice
  is a screen preference kept on the device (`revo.theme`, like the language), set by
  `lib/theme.ts`. Only the signed-in app follows it; the landing and sign-in pages stay dark (they
  sit on night photos). `main.tsx` sets the theme before the first screen on app pages, so there is
  no dark flash while the session loads (inline scripts are blocked by the page rule). Other open
  tabs follow a change (`storage` event). Every screen outside the app (landing, sign-in, sign-up,
  the email code) puts dark back (`useDarkOutsideApp` in `Gate`), also when a signed-out visitor
  opens an app link and is sent to the landing page.
- **One empty state**: `components/EmptyState.tsx` (orange icon in a round badge, title, a line, at
  most one action), used on Saved, Questions and Groups. The `.empty` style is shared with Garage,
  Market, Inbox and Alerts, which now look the same (centred).

## Results

|                                | before                      | after                               |
| ------------------------------ | --------------------------- | ----------------------------------- |
| text sizes in style files      | 23                          | 8 (+4 landing headline sizes)       |
| corner sizes                   | 15                          | 4                                   |
| hex colours outside tokens.css | 68                          | 0 (test-enforced)                   |
| `rgb()/rgba()` outside tokens  | 42                          | 0 (test-enforced)                   |
| colours in .ts/.tsx code       | 17 hex + 1 rgb()            | 4 (Google logo only, test-enforced) |
| `backdrop-filter`              | 4                           | 2 (sheet backdrops only)            |
| tab bar                        | glass, icons only, on forms | solid, labelled, hidden on forms    |

## Consequences

- New CSS files from other features must use the tokens, or the web tests fail. If a value is
  missing, add a token to tokens.css (one place, reviewed).
- Some text moved by 1–2 px to the nearest step (14 → 15, 17 → 18, 20 and 24 → 22). The look stays
  the same; the hierarchy is clearer.
- The light theme is new: screens built later must be checked in both themes. Colours that must stay
  the same on photos use the photo tokens.
- Spacing values written in px (paddings, gaps) are not yet all on the spacing tokens; the guard does
  not check them. That is a later step.
