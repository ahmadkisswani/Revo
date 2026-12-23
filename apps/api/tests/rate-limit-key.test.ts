import { describe, expect, it } from "vitest";
import { emailLimitKey } from "../src/middleware/rate-limit";

describe("sign-in limit per email", () => {
  it("is the same for any spelling of one email, and never holds the email itself", async () => {
    const a = await emailLimitKey("sign-in", "Lina@Example.com ");
    const b = await emailLimitKey("sign-in", "lina@example.com");
    expect(a).toBe(b);
    expect(a.startsWith("sign-in:email:")).toBe(true);
    expect(a).not.toContain("lina");
    expect(await emailLimitKey("sign-in", "other@example.com")).not.toBe(a);
  });
});
