import type { RevoEvent } from "./events";

export interface Env {
  APP_ENV: "development" | "staging" | "production";
  /** The deployed git commit, set only by the production release (ADR 0085). */
  GIT_SHA?: string;
  /** Comma-separated origins allowed to make state-changing requests. */
  APP_ORIGINS: string;
  /** Secret mixed into every password hash; set with `wrangler secret put`. */
  PASSWORD_PEPPER?: string;
  /** Firebase web settings for "Continue with Google"; Worker secrets, never in the repo. */
  FIREBASE_API_KEY?: string;
  FIREBASE_AUTH_DOMAIN?: string;
  FIREBASE_PROJECT_ID?: string;
  FIREBASE_APP_ID?: string;
  /** Development and tests only: an extra public key (JWKS JSON) for test Google tokens. */
  FIREBASE_TEST_JWKS?: string;
  ASSETS: Fetcher;
  AUTH_DB: D1Database;
  PEOPLE_DB: D1Database;
  GARAGE_DB: D1Database;
  /** Marketplace: listings, gallery and conversations (see ADR 0006). */
  MARKET_DB: D1Database;
  /** Posts, likes and comments (see ADR 0008). */
  POSTS_DB: D1Database;
  /** The alerts service (its own Worker and database), ADR 0014. */
  ALERTS: Service<import("@revo/alerts").default>;
  /** The search service: word and meaning search (ADR 0017). */
  SEARCH: Service<import("@revo/search").default>;
  /** The moderation service: checks text and keeps strikes (ADR 0016). */
  MODERATION: Service<import("@revo/moderation").default>;
  /** GIF search (ADR 0034): a secret; without it the GIF button says GIFs aren't available. */
  GIPHY_API_KEY?: string;
  GIPHY_API_BASE?: string;
  /** Tests only: a stand-in for Google's photo host (development). */
  GOOGLE_PHOTO_TEST_ORIGIN?: string;
  /** One LiveHub per person: their open app windows (ADR 0012). */
  LIVE: DurableObjectNamespace<import("./modules/live/hub").LiveHub>;
  /** Car photos (Workers KV until R2 is enabled; see ADR 0005). */
  PHOTOS: KVNamespace;
  /** Photo storage (new photos). */
  PHOTOS_R2: R2Bucket;
  /**
   * Optional public bucket for resized copies only (ADR 0028). The photo domain (PHOTO_CDN_URL)
   * must point at this bucket, never at PHOTOS_R2, which holds the originals.
   */
  PHOTOS_PUBLIC_R2?: R2Bucket;
  /** Cloudflare Images: resizes photos into smaller copies. */
  IMAGES?: ImagesBinding;
  EVENTS: Queue<RevoEvent>;
  /** Cloudflare Email Service; staging and production only (local development logs instead). */
  EMAIL?: SendEmail;
  /**
   * Staging only: emails at this domain (e.g. "revo.demo") start confirmed, for demo people.
   * Such addresses can't receive email. Ignored in production.
   */
  AUTO_VERIFY_EMAIL_DOMAIN?: string;
  /**
   * Optional. The public address of the photo bucket (an R2 custom domain), such as
   * "https://photos.example.com". When set, the app loads resized photos straight from there, so
   * photo views don't run the Worker. Unset: photos come through /api/v1/photos as before.
   */
  PHOTO_CDN_URL?: string;
  /** Admin dashboard counters (ADR 0025). */
  ANALYTICS_DB: D1Database;
  /** Private messages between people (ADR 0029). */
  CHATS_DB: D1Database;
  /** Groups: members, roles, bans (ADR 0030). */
  GROUPS_DB: D1Database;
  /** Who may open /admin: account ids or emails, comma separated. Unset: nobody. */
  ADMIN_IDS?: string;
  /** The address Revo's emails come from, on a domain onboarded to Email Service. */
  EMAIL_FROM?: string;
  AUTH_LIMITER?: RateLimit;
  WRITE_LIMITER?: RateLimit;
  /** Shared links for visitors, per address (ADR 0073). */
  PUBLIC_LIMITER?: RateLimit;
  /** Link-preview bots (WhatsApp, X…), per bot and address (ADR 0073). */
  PREVIEW_LIMITER?: RateLimit;
}

/** The signed-in caller, resolved from the session cookie. */
export interface Caller {
  accountId: string;
  username: string;
  displayName: string;
  email: string;
  emailVerified: boolean;
  sessionId: string;
  /** How the session came: the browser cookie, or a phone app's bearer token. */
  via: "cookie" | "token";
  /** A phone's access token runs out at this time (ADR 0074); the live connection closes then. */
  accessExpiresAt?: string;
  /** Phone sessions only: the phone's own id it signed in with (ADR 0074, 0080). */
  deviceId?: string;
}

export interface AppVariables {
  requestId: string;
  caller: Caller | null;
  /** Set by the admin guard (ADR 0048). */
  adminRole?: import("@revo/contracts").AdminRole;
}

export type AppEnv = { Bindings: Env; Variables: AppVariables };
