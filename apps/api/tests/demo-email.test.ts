import { describe, expect, it } from "vitest";
import type { Env } from "../src/env";
import { isDemoEmail } from "../src/modules/auth/service";

const env = (APP_ENV: Env["APP_ENV"], AUTO_VERIFY_EMAIL_DOMAIN?: string) =>
  ({ APP_ENV, AUTO_VERIFY_EMAIL_DOMAIN }) as Env;

describe("demo emails (staging only)", () => {
  it("start confirmed only at the configured domain, outside production", () => {
    expect(isDemoEmail(env("staging", "revo.demo"), "demo.laith@revo.demo")).toBe(true);
    expect(isDemoEmail(env("staging", "revo.demo"), "Demo.Laith@REVO.demo")).toBe(true);
    expect(isDemoEmail(env("staging", "revo.demo"), "someone@gmail.com")).toBe(false);
    expect(isDemoEmail(env("staging", "revo.demo"), "x@evil-revo.demo.com")).toBe(false);
    expect(isDemoEmail(env("staging"), "demo.laith@revo.demo")).toBe(false);
    expect(isDemoEmail(env("production", "revo.demo"), "demo.laith@revo.demo")).toBe(false);
  });
});
