import { SITE, SITE_ENVIRONMENTS, siteFileSchema, siteSettingsSchema } from "@revo/contracts/site";
import { describe, expect, it } from "vitest";
import { vapidSubject } from "../../alerts/src/push";
import { applyChanges } from "../../../scripts/site-settings.mjs";
import type { Env } from "../src/env";
import { allowedOrigins } from "../src/middleware/security";
import { publicConfig } from "../src/modules/config/service";
import { BASE, Client } from "./helpers";

describe("site settings (config/site.json, ADR 0084)", () => {
  it("is a valid file: a name, an email and https addresses for staging and production", () => {
    expect(siteFileSchema.safeParse(SITE).success).toBe(true);
    for (const env of SITE_ENVIRONMENTS)
      expect(Object.keys(SITE[env]).sort()).toEqual([
        "apiOrigin",
        "companyName",
        "contactEmail",
        "publicOrigin",
      ]);
  });

  it("refuses a bad email, a plain-http address or an address with a path", () => {
    const good = SITE.staging;
    expect(siteSettingsSchema.safeParse(good).success).toBe(true);
    for (const bad of [
      { ...good, contactEmail: "not-an-email" },
      { ...good, publicOrigin: "http://revo.example" },
      { ...good, apiOrigin: "https://revo.example/" },
      { ...good, publicOrigin: "https://revo.example/app" },
      { ...good, companyName: "  " },
      { ...good, companyName: "Revo'; evil()" },
      { ...good, companyName: "Revo\nLtd" },
      { ...good, companyName: 'Revo "Cars"' },
      { ...good, companyName: "Revo $name" },
      { ...good, contactEmail: "a'b@revo.example" },
    ]) {
      expect(siteSettingsSchema.safeParse(bad).success).toBe(false);
    }
  });

  it("gives staging and production their own values, and local development the address it was asked on", () => {
    expect(publicConfig({ APP_ENV: "production" }, "https://other.example/api/v1/config")).toEqual(
      SITE.production,
    );
    expect(publicConfig({ APP_ENV: "staging" }, "https://other.example/api/v1/config")).toEqual(SITE.staging);
    expect(publicConfig({ APP_ENV: "development" }, "http://localhost:8787/api/v1/config")).toEqual({
      ...SITE.staging,
      publicOrigin: "http://localhost:8787",
      apiOrigin: "http://localhost:8787",
    });
  });
});

describe('the "Change site settings" workflow script', () => {
  it("changes only what was given, and its result passes the same check", () => {
    const next = applyChanges(SITE, "production", { contactEmail: " team@revo.example ", companyName: "" });
    expect(next.production).toEqual({ ...SITE.production, contactEmail: "team@revo.example" });
    expect(next.staging).toEqual(SITE.staging);
    expect(siteFileSchema.safeParse(next).success).toBe(true);
  });

  it("refuses bad values and unknown environments", () => {
    expect(() => applyChanges(SITE, "staging", { contactEmail: "nope" })).toThrow(/contactEmail/);
    expect(() => applyChanges(SITE, "staging", { apiOrigin: "http://revo.example" })).toThrow(/apiOrigin/);
    expect(() => applyChanges(SITE, "dev", {})).toThrow(/staging or production/);
    // The same rules as the contracts: a name that would break the generated Dart is refused.
    expect(() => applyChanges(SITE, "staging", { companyName: "Revo'Cars" })).toThrow(/companyName/);
  });
});

describe("allowed browser origins", () => {
  it("are the site's own addresses from the file, plus any extra ones", () => {
    const env = (APP_ENV: Env["APP_ENV"], APP_ORIGINS: string) => ({ APP_ENV, APP_ORIGINS }) as Env;
    expect(allowedOrigins(env("production", ""))).toEqual([SITE.production.publicOrigin]);
    expect(allowedOrigins(env("staging", "https://extra.example/"))).toEqual([
      SITE.staging.publicOrigin,
      "https://extra.example",
    ]);
    expect(allowedOrigins(env("development", "http://localhost:5173"))).toEqual(["http://localhost:5173"]);
  });
});

describe("push contact (VAPID subject)", () => {
  it("is the contact email of the Worker's environment", () => {
    expect(vapidSubject({ SITE_ENV: "production" })).toBe(`mailto:${SITE.production.contactEmail}`);
    expect(vapidSubject({ SITE_ENV: "staging" })).toBe(`mailto:${SITE.staging.contactEmail}`);
    expect(vapidSubject({})).toBe(`mailto:${SITE.staging.contactEmail}`);
  });
});

describe("GET /config", () => {
  it("answers signed out, with the site settings, cached for a few minutes", async () => {
    const res = await new Client().call("GET", "/config");
    expect(res.status).toBe(200);
    const origin = new URL(BASE).origin;
    expect(res.body).toEqual({
      companyName: SITE.staging.companyName,
      contactEmail: SITE.staging.contactEmail,
      publicOrigin: origin,
      apiOrigin: origin,
    });
    expect(res.headers.get("cache-control")).toBe("public, max-age=300");
  });
});
