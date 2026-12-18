import { describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "../src/lib/crypto";

describe("password hashing", () => {
  it("verifies the right password and rejects others", async () => {
    const hash = await hashPassword("correct-horse-battery", "pepper");
    expect(hash).toMatch(/^pbkdf2-sha256\$100000\$/);
    expect(await verifyPassword("correct-horse-battery", "pepper", hash)).toBe(true);
    expect(await verifyPassword("wrong", "pepper", hash)).toBe(false);
  });

  it("depends on the pepper", async () => {
    const hash = await hashPassword("correct-horse-battery", "pepper");
    expect(await verifyPassword("correct-horse-battery", "another-pepper", hash)).toBe(false);
  });

  it("salts every hash", async () => {
    const [a, b] = await Promise.all([hashPassword("same", "p"), hashPassword("same", "p")]);
    expect(a).not.toBe(b);
  });
});
