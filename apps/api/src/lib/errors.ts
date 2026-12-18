import type { ApiErrorCode, ApiProblem } from "@revo/contracts";
import type { ContentfulStatusCode } from "hono/utils/http-status";

const TITLES: Record<ApiErrorCode, string> = {
  validation_failed: "Some details need fixing",
  unauthenticated: "Please sign in",
  forbidden: "Not allowed",
  not_found: "Not found",
  conflict: "Already exists",
  rate_limited: "Too many tries, wait a minute",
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
