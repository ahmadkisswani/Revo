import type { ApiErrorCode, ApiProblem, ModerationAction, ModerationCategory } from "@revo/contracts";
import type { ContentfulStatusCode } from "hono/utils/http-status";

const TITLES: Record<ApiErrorCode, string> = {
  content_blocked: "This breaks Revo's rules",
  suspended: "Your account is suspended",
  validation_failed: "Some details need fixing",
  unauthenticated: "Please sign in",
  forbidden: "Not allowed",
  not_found: "Not found",
  conflict: "Already exists",
  rate_limited: "Too many tries, wait a minute",
  details_needed: "One detail is needed first",
  internal: "Something went wrong on our side",
};

/** An error that is safe to show the user. Anything else becomes a generic 500. */
export class ApiError extends Error {
  constructor(
    readonly status: ContentfulStatusCode,
    readonly code: ApiErrorCode,
    detail?: string,
    readonly fields?: Record<string, string>,
  ) {
    super(detail ?? TITLES[code]);
  }

  /** Asks for one "About you" detail the feature needs, e.g. { birthYear: "details.birthYearNeeded" } (ADR 0039). */
  static detailsNeeded(fields: Record<string, string>) {
    return new ApiError(428, "details_needed", "Add this first", fields);
  }
  static validation(fields: Record<string, string>) {
    return new ApiError(400, "validation_failed", "Check the highlighted fields", fields);
  }
  static unauthenticated(detail?: string) {
    return new ApiError(401, "unauthenticated", detail);
  }
  static forbidden(detail?: string) {
    return new ApiError(403, "forbidden", detail);
  }
  static notFound(detail?: string) {
    return new ApiError(404, "not_found", detail);
  }
  static conflict(detail: string, fields?: Record<string, string>) {
    return new ApiError(409, "conflict", detail, fields);
  }
  /** Not published by moderation; says why and what happened to the account (ADR 0016). */
  static contentBlocked(reason: ModerationCategory, action: ModerationAction, until: string | null) {
    return new ApiError(422, "content_blocked", "This can't be published", {
      reason,
      action,
      ...(until ? { until } : {}),
    });
  }
  static suspended(until: string) {
    return new ApiError(403, "suspended", "Your account is suspended", { until });
  }
  /** One of the two people blocked the other (ADR 0018). */
  static blocked() {
    return new ApiError(403, "forbidden", "Not possible with this person", { person: "person.blocked" });
  }
  static rateLimited() {
    return new ApiError(429, "rate_limited");
  }

  toProblem(requestId: string): ApiProblem {
    return {
      type: `https://revo.app/problems/${this.code}`,
      title: TITLES[this.code],
      status: this.status,
      code: this.code,
      detail: this.message,
      requestId,
      ...(this.fields ? { fields: this.fields } : {}),
    };
  }
}

export function internalProblem(requestId: string): ApiProblem {
  return {
    type: "https://revo.app/problems/internal",
    title: TITLES.internal,
    status: 500,
    code: "internal",
    requestId,
  };
}
