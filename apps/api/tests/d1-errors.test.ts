import { describe, expect, it } from "vitest";
import { isTransientD1Error } from "../src/lib/d1-errors";

describe("transient D1 errors", () => {
  it("knows the D1 errors that the Cloudflare docs say to retry", () => {
    // From https://developers.cloudflare.com/d1/observability/debug-d1/ ("Retry the operation").
    for (const message of [
      "D1_ERROR: Network connection lost.",
      "D1_ERROR: D1 DB reset because its code was updated.",
      "D1_ERROR: Internal error while starting up D1 DB storage caused object to be reset.",
      "D1_ERROR: Internal error in D1 DB storage caused object to be reset.",
      "D1_ERROR: Cannot resolve D1 DB due to transient issue on remote node.",
      "D1_ERROR: Replica disconnected from primary.",
      // Not "retry" in the docs (they say send less), but one retry after a short wait helps (ADR 0064).
      "D1_ERROR: D1 DB is overloaded. Requests queued for too long.",
      "D1_ERROR: D1 DB is overloaded. Too many requests queued.",
    ]) {
      expect(isTransientD1Error(new Error(message)), message).toBe(true);
    }
  });

  it("does not retry errors that would fail again or are not safe to repeat", () => {
    for (const message of [
      "D1_ERROR: no such table: posts",
      "D1_ERROR: D1 DB storage operation exceeded timeout which caused object to be reset.",
      "D1_ERROR: D1 DB exceeded its CPU time limit and was reset.",
      "D1_ERROR: Can't read from request stream because client disconnected.",
      "D1_TYPE_ERROR: Type 'undefined' not supported for value 'undefined'",
      "Your account has exceeded D1's free tier daily row write limit.",
      "boom",
    ]) {
      expect(isTransientD1Error(new Error(message)), message).toBe(false);
    }
  });

  it("reads the message from anything thrown, also through an RPC or a wrapped error", () => {
    expect(isTransientD1Error("Network connection lost.")).toBe(true);
    expect(
      isTransientD1Error(
        new Error(
          "outbox relay failed for 1 database: MARKET_DB. MARKET_DB (Error: D1_ERROR: Network connection lost.)",
        ),
      ),
    ).toBe(true);
    expect(isTransientD1Error(undefined)).toBe(false);
  });
});
