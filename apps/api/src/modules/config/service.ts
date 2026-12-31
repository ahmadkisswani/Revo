import { SITE, type PublicConfig } from "@revo/contracts/site";
import type { Env } from "../../env";

/**
 * Revo's site settings for this environment, from config/site.json (ADR 0084): one file holds the
 * company name, contact email, public address and API address. Local development has no entry:
 * it uses staging's name and email, and the address it was asked on.
 */
export function publicConfig(env: Pick<Env, "APP_ENV">, requestUrl: string): PublicConfig {
  if (env.APP_ENV === "staging" || env.APP_ENV === "production") return { ...SITE[env.APP_ENV] };
  const asked = new URL(requestUrl).origin;
  return { ...SITE.staging, publicOrigin: asked, apiOrigin: asked };
}
