import { describe, expect, it } from "vitest";
import { BATCH, isNightlyRun, retentionPlan } from "../src/lib/retention";

const now = Date.parse("2026-12-23T02:01:00Z");

describe("nightly clean-up", () => {
  it("runs once a night, at the 02:00 run", () => {
    expect(isNightlyRun(now)).toBe(true);
    expect(isNightlyRun(Date.parse("2026-12-23T02:05:00Z"))).toBe(false);
    expect(isNightlyRun(Date.parse("2026-12-23T14:00:00Z"))).toBe(false);
  });

  it("only removes old helper data, in small batches, never posts or accounts", () => {
    const plan = retentionPlan(now);
    for (const step of plan) {
      expect(step.sql).toMatch(
        /^DELETE FROM (outbox|processed_events|notes|session_tokens|sessions|email_codes|post_views|api_hourly|active_days|api_errors|failed_events|health_notices) /,
      );
      expect(step.sql).toContain(`LIMIT ${BATCH}`);
    }
    expect(plan.find((s) => s.sql.includes("FROM outbox"))?.cutoff).toBe("2026-12-16T02:01:00.000Z");
    expect(plan.find((s) => s.sql.includes("FROM post_views"))?.cutoff).toBe("2026-09-24T02:01:00.000Z");
    expect(plan.find((s) => s.sql.includes("FROM api_hourly"))?.cutoff).toBe("2026-10-24T02");
    // Kept long enough to be looked at and sent again; they can hold names, so not longer.
    expect(plan.find((s) => s.sql.includes("FROM failed_events"))?.cutoff).toBe("2026-12-09T02:01:00.000Z");
    expect(plan.find((s) => s.sql.includes("FROM api_errors"))?.cutoff).toBe("2026-12-09T02");
    expect(plan.find((s) => s.sql.includes("FROM health_notices"))?.cutoff).toBe("2026-12-09T02:01:00.000Z");
  });
});
