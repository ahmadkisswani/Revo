# Revo

**The social app for people who love their cars.** Show your car, ask owners of the same model for help, and see what they are building.

Revo is serverless on Cloudflare: it costs close to nothing while small, and grows by itself with traffic. The same product, built as Java microservices, lives in [social-media-platform](https://github.com/ahmadkisswani/social-media-platform).

| Welcome                                    | Sign up                                                            | Home                                 |
| ------------------------------------------ | ------------------------------------------------------------------ | ------------------------------------ |
| ![Welcome](docs/screenshots/1-welcome.png) | ![Sign up with field errors](docs/screenshots/2-signup-errors.png) | ![Home](docs/screenshots/3-home.png) |

## What works today

- One-screen sign-up (name, email, password) and sign-in, with errors in plain words under each field.
- **Easy sign-in:** "Continue with Google" (through Firebase Authentication) and **passkeys**: sign in with Face ID, a fingerprint or the screen lock, or scan a QR code with your phone on a computer. Add and remove passkeys on Me.
- **Email codes:** new accounts confirm their email with a 6-digit code, and "Forgot your password?" sends a code to choose a new one (Cloudflare Email Service).
- **Safe community:** posts, comments, messages, listings and profiles are checked before they are published. Bad words (English and Arabic) and, with AI, racism, sexual content and violence are blocked; photos are checked for nudity and graphic violence. Strikes lead to a warning, then suspensions of 3 days, 30 days, then a ban.
- **Block people:** they can't comment on your posts, message you or follow you, and you don't see their posts.
- **Search:** posts, people and listings, by words and by meaning, in English and Arabic, with results while typing; "More like this" under every post.
- Sessions that stay signed in while you use the app (30 days, sliding) and really end on sign-out.
- A profile for every new account, created through an event, so modules stay independent; edit your name and bio on Me.
- English and Arabic, with a right-to-left layout and an Arabic typeface; the choice is remembered.
- **My Garage:** add up to five cars (make, model, year, nickname) with a photo; a VIN can fill in the details. Photos are resized on the phone and lose their location data before upload.
- Works on phones and computers: a bottom tab bar on phones, a side menu and a card grid on wider screens.
- **Market:** sell or rent a car from your garage, or sell a part (wheels, body, engine, gearbox, interior, electronics, lights). Up to 8 swipeable photos per listing, filters for cars for sale, cars for rent and parts, and search by words.
- **Talk to the seller:** private chat inside Revo with an unread badge on the Inbox tab; sellers can also add a phone number for calls and WhatsApp. No payments in the app.
- **Fast photos:** stored in R2, smaller copies for phones (320–1600 px WebP, made once), cached at the edge.
- **Live updates:** new chat messages and alerts appear at once (Durable Objects + WebSockets).
- **Alerts:** likes, comments and new followers, with a number on the Alerts tab.
- **Follow people:** profile pages with posts, garage and listings; follower counts; an Everyone / Following switch on the feed.
- **Feed:** posts with words and up to 4 photos, tagged with a car from your garage, with likes and comments. Adding a car to your garage makes an automatic post.
- Four tabs: Home (the feed), Market, Inbox, Me (profile, My garage, sign-in methods), built mobile-first with Revo's own design.

## Architecture

```mermaid
flowchart TB
  web["Web app (React)\nserved as static assets"] -->|"/api/v1, session cookie"| worker
  subgraph worker["API Worker (Hono)"]
    auth["auth module"]
    people["people module"]
    garage["garage module"]
    market["market module"]
  end
  auth -->|"account + event in one transaction"| authdb[("D1: revo-auth\naccounts, sessions, outbox")]
  auth -->|"outbox relay"| queue[["Queue: revo-events"]]
  cron["Cron, every 5 min"] -->|"retries unsent events"| queue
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
  moderation --> moderationdb[("D1: revo-moderation\nstrikes, warnings, suspensions")]
  moderation -->|"Llama Guard, within the free daily share"| ai["Workers AI"]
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

## Security

- Passwords: PBKDF2-SHA256 (100,000 rounds) with a per-user salt and a secret pepper kept outside the database.
- Sessions: a random 256-bit token in an `HttpOnly`, `SameSite=Lax`, `Secure` cookie. Only its SHA-256 is stored, so a database leak gives no working sessions.
- Same response time and message for a wrong password and an unknown email.
- CSRF: every write needs the `X-Revo-Client` header and a matching `Origin`.
- Rate limits: 10 sign-in or sign-up attempts per minute per IP, 60 writes per minute per account.
- Email codes: 6 random digits, only a hash stored, 10 minutes, 5 tries, a new one at most once a minute. "Forgot password" answers the same for every email.
- Moderation (ADR 0016): free by design. The word list always runs; Llama Guard stops at 300 checks a day, inside Workers AI's free daily share, and then OpenAI's free moderation model takes over. Photos use OpenAI's model; its key is a secret on the moderation Worker only.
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
- **Production** (`revo`) will be wired the same way, with a manual trigger, before the private beta.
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

## Roadmap

Nine two-week sprints to a private beta at week 10 and public launch at week 14. See [docs/roadmap.md](docs/roadmap.md).
