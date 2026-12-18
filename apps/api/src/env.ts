import type { RevoEvent } from "./events";

export interface Env {
  APP_ENV: "development" | "staging" | "production";
  /** Comma-separated origins allowed to make state-changing requests. */
  APP_ORIGINS: string;
  /** Secret mixed into every password hash; set with `wrangler secret put`. */
  PASSWORD_PEPPER?: string;
  ASSETS: Fetcher;
  AUTH_DB: D1Database;
  PEOPLE_DB: D1Database;
  EVENTS: Queue<RevoEvent>;
  AUTH_LIMITER?: RateLimit;
  WRITE_LIMITER?: RateLimit;
}

/** The signed-in caller, resolved from the session cookie. */
export interface Caller {
  accountId: string;
  username: string;
  displayName: string;
  email: string;
  sessionId: string;
}

export interface AppVariables {
  requestId: string;
  caller: Caller | null;
}

export type AppEnv = { Bindings: Env; Variables: AppVariables };
