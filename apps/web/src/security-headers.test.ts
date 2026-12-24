import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// Cloudflare serves the app's pages with the headers in public/_headers.
const file = resolve(process.cwd(), "public/_headers");
const rules = existsSync(file) ? readFileSync(file, "utf8") : "";

describe("security headers on the app's pages", () => {
  it("can't be framed by other sites (clickjacking)", () => {
    expect(rules).toMatch(/frame-ancestors 'none'/);
    expect(rules).toMatch(/X-Frame-Options: DENY/);
  });

  it("blocks plugins, foreign <base> and form posts to other sites", () => {
    expect(rules).toMatch(/object-src 'none'/);
    expect(rules).toMatch(/base-uri 'self'/);
    expect(rules).toMatch(/form-action 'self'/);
  });

  it("sends the usual hardening headers", () => {
    expect(rules).toMatch(/X-Content-Type-Options: nosniff/);
    expect(rules).toMatch(/Referrer-Policy: strict-origin-when-cross-origin/);
    expect(rules).toMatch(/Strict-Transport-Security: max-age=31536000/);
    expect(rules).toMatch(/Permissions-Policy: .*geolocation=\(\)/);
  });
});

describe("where the app's pages may connect", () => {
  const connect = rules.match(/connect-src ([^;]+);/)?.[1]?.split(/\s+/) ?? [];

  it("opens live updates only to Revo itself, not to any WebSocket host", () => {
    expect(connect).toContain("'self'");
    expect(connect).not.toContain("wss:");
    expect(connect).not.toContain("ws:");
    expect(connect.filter((source) => /^wss?:/.test(source))).toEqual([]);
  });

  it("allows no wildcard source except Google's sign-in hosts", () => {
    expect(connect.filter((source) => source.includes("*"))).toEqual([
      "https://*.googleapis.com",
      "https://*.firebaseapp.com",
    ]);
  });
});
