import { describe, expect, it } from "vitest";
import { ApiRequestError } from "../api/client";
import { requestErrors } from "./form-errors";

describe("requestErrors", () => {
  it("keeps the moderation reason, so the person sees why (ADR 0066)", () => {
    const error = new ApiRequestError({
      type: "about:blank",
      title: "This can't be published",
      status: 422,
      code: "content_blocked",
      fields: { reason: "harassment", action: "warning" },
    });
    expect(requestErrors(error)).toEqual({ form: "content.warning.harassment" });
  });

  it("still works without a reason", () => {
    const error = new ApiRequestError({
      type: "about:blank",
      title: "This can't be published",
      status: 422,
      code: "content_blocked",
      fields: { action: "blocked" },
    });
    expect(requestErrors(error)).toEqual({ form: "content.blocked" });
  });

  it("passes the end of a suspension along, so the message can say until when", () => {
    const error = new ApiRequestError({
      type: "about:blank",
      title: "This can't be published",
      status: 422,
      code: "content_blocked",
      fields: { reason: "threat", action: "suspended", until: "2027-01-03T10:00:00.000Z" },
    });
    expect(requestErrors(error)).toEqual({ form: "content.suspended.threat@2027-01-03T10:00:00.000Z" });
  });
});
