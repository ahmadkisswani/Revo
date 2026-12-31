# Revo

**The social app for people who love their cars.** Show your car, ask owners of the same model for help, and see what they are building.

Revo is serverless on Cloudflare: it costs close to nothing while small, and grows by itself with traffic. The same product, built as Java microservices, lives in [social-media-platform](https://github.com/ahmadkisswani/social-media-platform).

| Home (dark)                                             | Post (light, Arabic)                                               | Group                                                                   | Shared link (signed out)                                             |
| ------------------------------------------------------- | ------------------------------------------------------------------ | ----------------------------------------------------------------------- | -------------------------------------------------------------------- |
| ![Home](docs/screenshots/tokens-phone-en-dark-home.png) | ![Post in Arabic](docs/screenshots/tokens-phone-ar-light-post.png) | ![Group page](docs/screenshots/group-header-phone390-ar-dark-group.png) | ![Public post](docs/screenshots/public-links-phone-en-dark-post.png) |

## What works today

- One-screen sign-up (name, email, password) and sign-in, with errors in plain words under each field.
- **Easy sign-in:** "Continue with Google" (through Firebase Authentication) and **passkeys**: sign in with Face ID, a fingerprint or the screen lock, or scan a QR code with your phone on a computer. Add and remove passkeys on Me.
- **Email codes:** new accounts confirm their email with a 6-digit code, and "Forgot your password?" sends a code to choose a new one (Cloudflare Email Service).
- **Safe community, checked before posting** (ADR 0066, 0070): every text people write (posts, comments, chats, listings, groups, names, car details) is checked before it is published. Bullying, threats, hate and sexual content are blocked; car talk and Jordanian banter ("killer exhaust", "يا حيوان على هالصوت") pass. Word lists in 12 languages (with Arabizi) run first, then OpenAI's free moderation model, with Llama Guard as a fallback; photos are checked too. Self-harm posts are blocked with a caring message and no punishment.
- **The AI decides reports** (ADR 0067): reported content is judged by fixed rules on severity and history, never by the number of reports. One ladder for everyone: strikes → warning → suspension of 3 days, 30 days, then a ban; serious content suspends at once. Reporters with accounts under 7 days don't count. People get a notice, can see **My account standing** (rule, reason, their own text) and appeal; serious appeals go to the super admin.
- **Block people:** they can't comment on your posts, message you, follow you, save or share your listings, or find you in search and group lists (moderators still see everyone so they can act).
- **Search:** posts, people and listings, by words and by meaning, in English and Arabic, with results while typing; "More like this" under every post.
- Sessions that stay signed in while you use the app (30 days, sliding) and really end on sign-out.
- A profile for every new account, created through an event, so modules stay independent; edit your name and bio on Me.
- English and Arabic, with a right-to-left layout and an Arabic typeface; the choice is remembered. Mixed Arabic/English text, hashtags, @mentions and car names keep their direction (ADR 0071).
- **Design system** (ADR 0072): one set of colour, text-size, spacing and corner tokens; **dark and light themes** (Settings → Appearance, or follow the phone); a solid tab bar with labels, hidden on forms and chats. A test blocks hard-coded colours and sizes, and another checks contrast in both themes.
- **Groups:** public and private groups with a photo, members, moderators, posts and join requests.
- **Explore:** car topics (drift, maintenance, electric, exhaust…) worked out from posts in English and Arabic; **Saved** posts and listings; **For You** feed.
- **Shared links** (ADR 0073): a shared post, listing or profile opens read-only for people without Revo, with link previews in WhatsApp and X. Off until the owner agrees (consent saved with time and text version), hidden from search engines, and "not available" looks the same for every refusal.
- **Fast on phones** (ADR 0069): data and photos are kept on the device and refreshed by live events, so screens open instantly and work offline.
- **My Garage:** add up to five cars (make, model, year, nickname) with a photo; a VIN can fill in the details. Photos are resized on the phone and lose their location data before upload.
- Works on phones and computers: a bottom tab bar on phones, a side menu and a card grid on wider screens.
- **Market:** sell or rent a car from your garage, or sell a part (wheels, body, engine, gearbox, interior, electronics, lights). Up to 8 swipeable photos per listing, filters for cars for sale, cars for rent and parts, and search by words.
- **Talk to the seller:** private chat inside Revo with an unread badge on the Inbox tab; sellers can also add a phone number for calls and WhatsApp. No payments in the app.
- **Fast photos:** stored in R2, smaller copies for phones (320–1600 px WebP, made once), cached at the edge.
- **Live updates:** new chat messages and alerts appear at once (Durable Objects + WebSockets).
- **Alerts:** likes, comments, followers, group and moderation notices, in Today / This week sections, with a number on the Alerts tab and web push.
- **Follow people:** profile pages with posts, garage and listings; follower counts; an Everyone / Following switch on the feed.
- **Feed:** posts with words and up to 4 photos, tagged with a car from your garage, with likes and comments. Adding a car to your garage makes an automatic post.
- Five tabs: Home (the feed), Market, Alerts, Inbox, Me (profile, My garage, settings), built mobile-first with Revo's own design.
- **Admin:** a dashboard of numbers and an AI decisions log (what the AI did and why, appeals waiting for a person, emergency undo for the super admin). Admins don't judge reports by hand.

## Architecture

```mermaid
flowchart TB
  web["Web app (React)\nserved as static assets"] -->|"/api/v1, session cookie"| worker
  subgraph worker["API Worker (Hono)"]
    auth["auth module"]
    people["people module"]
    garage["garage module"]
    market["market module"]
    posts["posts, groups, chats, reports,\npublic, admin … modules"]
  end
  posts --> postsdb[("D1: revo-posts, revo-groups,\nrevo-chats, revo-analytics")]
  auth -->|"account + event in one transaction"| authdb[("D1: revo-auth\naccounts, sessions, outbox")]
  auth -->|"outbox relay"| queue[["Queue: revo-events"]]
  cron["Cron, every 5 min: one job at a time\n(outbox relay, AI report check, topics, search;\nnightly cleanup and account erase)"] -->|"retries unsent events"| queue
  queue -->|"user.registered"| people
  people --> peopledb[("D1: revo-people\nprofiles, processed events")]
  garage -->|"car + car.added in one transaction"| garagedb[("D1: revo-garage\ncars, outbox")]
  garage --> photos[("KV: revo-photos\ncar photos")]
  garage -->|"outbox relay"| queue
  market -->|"listings, gallery, chats"| marketdb[("D1: revo-market\nlistings, photos, conversations, messages")]
  market -->|"gallery photos"| photos
  market -->|"carsByIds()"| garage
  queue -.->|"after 5 failed tries"| dlq[["Dead-letter queue"]]
  worker -->|"service binding"| alerts["Alerts Worker"]
  alerts --> alertsdb[("D1: revo-alerts")]
  worker -->|"service binding: check text, suspensions"| moderation["Moderation Worker"]
  moderation --> moderationdb[("D1: revo-moderation\nstrikes, suspensions, reports,\nappeals, AI decisions log")]
  moderation -->|"text and photos first"| openai["OpenAI moderation (free)"]
  moderation -->|"fallback: Llama Guard"| ai["Workers AI"]
  worker -->|"service binding: search, similar"| search["Search Worker"]
  search --> searchdb[("D1: revo-search\nword index (FTS5)")]
  search --> vectors[("Vectorize: revo-search\nmeaning vectors")]
  queue -->|"post.created, search.changed"| worker
```

- **One Worker** serves the web app and the API. Cloudflare runs it close to every user and adds copies as traffic grows.
- **Services in their own Workers**, split out one at a time (ADR 0014): alerts, moderation and search each run as their own Worker with their own database, with no public address; the main Worker is the front door and calls them through service bindings.
- **A module per area** (auth, people, garage, market, posts, alerts; posts, feed and alerts come next), each with **its own D1 database**. Modules never read each other's tables; they talk through **events on a Queue**.
- **No lost events:** an account and its `user.registered` event are written in one D1 transaction (outbox). A relay sends it right away, and a cron job retries anything that failed. Consumers record each event id, so a repeated message changes nothing.

- **Layers inside each module** (ADR 0052): `routes.ts` is the API layer only (parse, guard, call, respond); `middleware/` holds only cross-cutting checks; `service.ts` holds the rules; `repository.ts` holds all SQL. The web app only renders: every rule and number comes from the API, and `apps/web/src/api/` is its only server access. See "Layers" in [docs/architecture.md](docs/architecture.md#layers-adr-0052).

More in [docs/architecture.md](docs/architecture.md) and the decision records in [docs/adr](docs/adr).

## Main flows

**Posting** (ADR 0066, 0070): nothing is published before it is checked.

```mermaid
flowchart LR
  write["Person writes a post,\ncomment, chat or listing"] --> words{"Word lists\n(12 languages)"}
  words -->|"strong word or\ninsult aimed at someone"| block["Blocked: 422 with the reason\n+ strike on the ladder"]
  words -->|"clean or only a hint"| ai{"OpenAI moderation\n(2.5 s, then let through)"}
  ai -->|"bullying, threat, hate, sexual"| block
  ai -->|"self-harm instructions"| care["Blocked, no strike,\ncaring message"]
  ai -->|"fine"| publish["Published"]
```

**Reports and appeals** (ADR 0067): the AI decides every 5 minutes; the number of reports never removes clean content.

```mermaid
flowchart LR
  report["Someone reports"] --> check["Cron: AI report check"]
  check --> rules{"Rules on severity\nand history"}
  rules -->|"nothing found"| keep["Kept"]
  rules -->|"offence"| act["Removed + ladder step\n(strike, warning, suspension)"]
  act --> notice["Owner gets a notice;\nMy account standing shows why"]
  notice --> appeal["Appeal"]
  appeal -->|"AI re-check clears it"| undo["Accepted: decision reversed"]
  appeal -->|"photo, spam, or ban / 30-day\nsuspension the AI would keep"| human["Super admin answers"]
```

**Shared links** (ADR 0073):

```mermaid
flowchart LR
  link["Link opened in WhatsApp / browser"] --> signed{"Signed in?"}
  signed -->|"yes"| app["Normal app page\n(block rules apply)"]
  signed -->|"no"| consent{"Owner agreed, account active,\ncontent visible?"}
  consent -->|"yes"| page["Read-only page + preview\n(noindex) → Join / Sign in → back to the page"]
  consent -->|"no"| na["Same 'not available' page"]
```

## Design

- **Tokens** in `apps/web/src/styles/tokens.css`: 8 text sizes, 4 corner sizes, named colours by role, each with a dark and a light value; taller lines for Arabic. `tokens.test.ts` fails on any hard-coded colour or size, and `contrast.test.ts` checks text contrast (4.5:1) in both themes.
- **Themes:** dark by default, light, or "same as my phone"; the sign-in and welcome pages stay dark.
- **Layout:** a solid bottom tab bar with labels on phones (hidden on forms and chats), a side menu on desktop; one empty-state pattern; actions that remove things sit in a "⋯" menu and ask first.
- **Right-to-left first:** user text is isolated with `<bdi>`, so Arabic and Latin mix correctly.

## Security

- Passwords: PBKDF2-SHA256 (100,000 rounds) with a per-user salt and a secret pepper kept outside the database.
- Sessions: a random 256-bit token in an `HttpOnly`, `SameSite=Lax`, `Secure` cookie. Only its SHA-256 is stored, so a database leak gives no working sessions.
- Same response time and message for a wrong password and an unknown email.
- CSRF: every write needs the `X-Revo-Client` header and a matching `Origin`.
- Rate limits: 10 sign-in or sign-up attempts per minute per IP, 60 writes per minute per account.
- Email codes: 6 random digits, only a hash stored, 10 minutes, 5 tries, a new one at most once a minute. "Forgot password" answers the same for every email.
- Moderation (ADR 0016, 0066): free by design. The word lists always run; OpenAI's free moderation model checks text and photos (its key is a secret on the moderation Worker only), with Llama Guard on Workers AI as the fallback. All text people write, including private chats, is sent to the moderation model; the privacy page must say so before launch.
- Shared links (ADR 0073): off until the owner agrees; public answers show only name, username, picture, cars and post text/photos; rate limited; `noindex`; the return address after sign-in only accepts Revo's own shared-page paths (no open redirect).
- Errors use [problem details](https://www.rfc-editor.org/rfc/rfc9457) with a stable `code`; internal details are logged, never returned.

## Project layout

```
apps/api            Cloudflare Worker: Hono API, queue consumer, cron; D1 migrations per module
apps/alerts         Alerts service: its own Worker and D1 database
apps/moderation     Moderation service: word list + Llama Guard, strikes and suspensions
apps/search         Search service: word index (D1 FTS5) + meaning vectors (Vectorize)
apps/web            React web app (Vite); Revo's own design, no component kit
packages/contracts  Request/response schemas (zod) shared by both
docs                Architecture, decisions, roadmap
```

## Run it locally

Needs Node 22.

```bash
npm install
npm run db:migrate:local   # every Worker's local databases
npm run dev:api     # API + built web app on http://127.0.0.1:8787
npm run dev:web     # web app with hot reload on http://localhost:5173
```

Checks (the same as CI):

```bash
npm run format:check && npm run lint && npm run typecheck && npm test && npm run build
npx playwright install chromium && npm run test:e2e
```

Locally no email is sent and every email code is `123456`; the AI check is off, so only the word list runs, and search finds by words only.

The API tests start the real Workers locally (D1, Queues and rate limits included) and call it over HTTP.

## Pipelines

- **CI** (`.github/workflows/ci.yml`) runs on every pull request and on `main` in two jobs:
  - formatting, lint, type check, tests and build;
  - end-to-end: a real browser signs up, edits the profile, signs out and in, and switches to Arabic, against the real Worker.
- **Staging deploys through Cloudflare Workers Builds:**
  - Every push to `main` installs, builds the web app, then for each Worker (alerts, moderation, search, then the main one) applies its D1 migrations and deploys it.
  - Build logs are in the Cloudflare dashboard under Workers & Pages → revo-staging → Deployments.
  - No API tokens are stored in GitHub.
- **Demo data on staging:** the "Seed staging demo data" workflow (Actions tab, Run workflow) adds demo people, cars, parts, listings and chats through the public API, with real, freely licensed photos from Wikimedia Commons (each listing credits its photos). It has a dry-run option that only lists the photos. Locally: `node scripts/demo/seed.mjs http://127.0.0.1:8787`.
- **Production** (`revo`) is released by hand with one click: see [Release to production](#release-to-production).
- **Google sign-in setup (once, by hand):**
  1. In the Firebase console, open the project → Authentication → Sign-in method → enable **Google**.
  2. Authentication → Settings → Authorized domains → add `revo-staging.ahmadkisswanisite.workers.dev` (and the production domain later).
  3. Project settings → Your apps → Web app: copy the four values into Worker secrets on `revo-staging`: `FIREBASE_API_KEY`, `FIREBASE_AUTH_DOMAIN`, `FIREBASE_PROJECT_ID`, `FIREBASE_APP_ID` (`npx wrangler secret put <NAME> --env staging`). They are never committed; until they are set the Google button stays hidden.
  - Locally, copy `apps/api/.dev.vars.example` to `.dev.vars` and fill it in.
- **Secrets:** `PASSWORD_PEPPER` is stored only on the Worker; it was generated inside Cloudflare and never shown. Never change it once people have signed up.

| Environment | URL                                                       |
| ----------- | --------------------------------------------------------- |
| Staging     | https://revo-staging.ahmadkisswanisite.workers.dev        |
| Production  | https://revo.ahmadkisswanisite.workers.dev (not live yet) |

## Release to production

One click puts a main commit that staging already runs on production (ADR 0085,
`.github/workflows/release-production.yml`). Only code moves: staging's people, posts and
photos stay on staging.

**Every release:** GitHub → **Actions** → **Release to production** → **Run workflow** → **Run**.
Leave the boxes empty to release the newest main commit with green CI (that is what staging
runs), or paste one main commit. GitHub then asks you to **Approve** (Review deployments →
production → Approve). The run:

1. checks the commit is on main, its CI passed, it is not older than the last release, and every
   database migration only adds (a file with DROP, DELETE FROM without WHERE, TRUNCATE or a
   RENAME stops the release);
2. after your approval: a quick type check and web tests, then each Worker updates its databases
   first and is deployed: alerts → moderation → search → API and website. The very first release
   also makes the password pepper and the notification key inside the run (never shown). They
   are made only when Cloudflare says they are missing **and** production has no accounts (no
   subscribed phones for the key). Otherwise the run stops: a lost secret must be put back by
   hand with its old value, never made again;
3. checks `GET /api/v1/health` answers `production` with exactly this commit (`version`);
4. builds the phone app for the production API (from `config/site.json`) and publishes it as the
   release **Revo mobile (production)** (tag `mobile-production`, APK + unsigned .ipa).

The run page shows a summary: the commit, the Workers deployed, the database changes, the health
answer and the phone app link.

**Going back:** run it again with only the **roll back to** box filled with an older main
commit. It deploys that commit's code. **Database data is never rolled back**: migrations only
add, so older code still works with the newer tables. The production phone app is not moved
back. (Cloudflare → Workers → the Worker → Deployments → Rollback also works, for one Worker.)

**If a run stops half way** (for example the API deploy fails after alerts, moderation and
search were deployed): nothing is lost. Database changes that were applied stay, and they only
add, so the old API and the new Workers work together. Fix the cause (the run page says what
failed) and run **Release to production** again with the **same commit**: it re-checks, applies
only the missing database changes and deploys all four Workers again in the safe order (alerts,
moderation, search first; the API that calls them last). Or go back with **roll back to**.

**One-time setup (Ahmad):**

1. **Environment:** GitHub → the repository → **Settings** → **Environments** → **New
   environment** → name it `production`.
   - Tick **Required reviewers** and add yourself. Now every run waits for your approval.
   - **Deployment branches and tags** → **Selected branches** → add `main`.
2. **Cloudflare token:** Cloudflare → **My Profile** → **API Tokens** → **Create Token** →
   **Create Custom Token**. Name: `revo-release`. Permissions (all **Account**, for your account
   only, no zone):
   - Workers Scripts: **Edit** (deploy the four Workers with all their bindings: KV, R2,
     Vectorize, Durable Object, AI and email sending need no extra permission; and secrets)
   - D1: **Edit** (apply migrations and check for accounts before a first secret). This is
     broad: it could also delete a database. D1 has no smaller permission that can run migrations.
   - Queues: **Edit** (the API's event queue consumer)
   - Workers R2 Storage: **Read** (only for the "photo storage exists" check)

   If a deploy later says one permission is missing, edit the token and add only that one.

3. **Secrets:** in the `production` environment → **Add environment secret**:
   `CLOUDFLARE_API_TOKEN` (the token) and `CLOUDFLARE_ACCOUNT_ID` (Cloudflare → Workers & Pages
   → right side "Account ID"). Never put them anywhere else.
4. **Optional, on the production Workers** after the first release (the run warns while they are
   missing): `FIREBASE_API_KEY`, `FIREBASE_AUTH_DOMAIN`, `FIREBASE_PROJECT_ID`, `FIREBASE_APP_ID`
   and `GIPHY_API_KEY` on `revo`; `OPENAI_API_KEY` on `revo-moderation`
   (`npx wrangler secret put <NAME> --env production -c apps/<worker>/wrangler.jsonc`). Add
   `revo.ahmadkisswanisite.workers.dev` to Firebase → Authentication → Authorized domains.

## When something breaks

Revo emails the contact address of `config/site.json` when a background job fails, events get stuck
or many people get errors (ADR 0086). What each email means, and how to get data back (any minute of
the last 30 days): [docs/engineering/recovery.md](docs/engineering/recovery.md).

## Changing the domain, email or company name

Revo's company name, contact email, public address (domain) and API address live in **one file**:
`config/site.json`, one block for `staging` and one for `production` (ADR 0084). The API
(`GET /api/v1/config`, shared-link previews, allowed browser origins), the alerts Worker (the push
contact), the website (Privacy, Terms, Help, shared links) and the phone app (its API address at
build time, contact and links at run time) all read it. Nothing else has them written in.

1. GitHub → **Actions** → **Change site settings** → **Run workflow**. Pick the environment and
   fill only what changes (empty boxes keep the old value). The run checks the values (a real
   email, `https://` addresses with no path) and opens a pull request.
2. The pull request was opened by GitHub's own token, so CI doesn't start by itself: press
   **Close**, then **Reopen**. When it is green, merge it. Staging deploys with the new values;
   production gets them with the next **Release to production**.
3. A new domain only: in Cloudflare, add it to the Worker (Workers & Pages → the Worker →
   Settings → Domains & Routes → Add → Custom domain), and add it to Firebase → Authentication →
   Authorized domains for Google sign-in. Passkeys are tied to the old domain: people sign in
   with their password or email code once, then add a new passkey.
   While moving, keep the old address working: add it to `APP_ORIGINS` in
   `apps/api/wrangler.jsonc` (staging or production block) so browsers still open on the old
   domain can sign in and post, and remove it once the old domain is gone.
4. Once, in the repository settings: Actions → General → allow GitHub Actions to create pull
   requests (needed for step 1).

Locally the same change is: `SITE_ENV=staging CONTACT_EMAIL=team@revo.example node scripts/site-settings.mjs`,
then `node scripts/mobile-gen.mjs`.

## Roadmap

Nine two-week sprints to a private beta at week 10 and public launch at week 14. See [docs/roadmap.md](docs/roadmap.md).
