/**
 * Revo's site settings (ADR 0084): company name, contact email, public address and API address,
 * per environment, in ONE file: config/site.json. Changing the domain, the email or the name is a
 * change of that file only (Actions › "Change site settings" opens the PR). Not secrets.
 */
import * as z from "zod/mini";
import file from "../../../config/site.json";

const httpsOrigin = z.string().check(
  z.refine((value) => {
    try {
      const url = new URL(value);
      return url.protocol === "https:" && url.origin === value;
    } catch {
      return false;
    }
  }, "an https address with no path or trailing slash, like https://revo.example"),
);

export const siteSettingsSchema = z.object({
  companyName: z.string().check(z.trim(), z.minLength(1), z.maxLength(80)),
  contactEmail: z
    .string()
    .check(z.trim(), z.maxLength(254), z.regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, "an email")),
  publicOrigin: httpsOrigin,
  apiOrigin: httpsOrigin,
});
export type SiteSettings = z.infer<typeof siteSettingsSchema>;

export const SITE_ENVIRONMENTS = ["staging", "production"] as const;
export type SiteEnvironment = (typeof SITE_ENVIRONMENTS)[number];

export const siteFileSchema = z.object({ staging: siteSettingsSchema, production: siteSettingsSchema });
export type SiteFile = z.infer<typeof siteFileSchema>;

/** config/site.json as it is in this build. */
export const SITE: SiteFile = file;

/**
 * GET /api/v1/config: what every app needs to know about where Revo lives. Phones and the
 * website read these instead of having an email or a domain written in.
 */
export interface PublicConfig {
  companyName: string;
  contactEmail: string;
  /** The address shared links, previews and QR codes use (no trailing slash). */
  publicOrigin: string;
  /** Where the API answers (no trailing slash). */
  apiOrigin: string;
}
