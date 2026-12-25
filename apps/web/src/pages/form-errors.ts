import type * as z from "zod/mini";
import { ApiRequestError } from "../api/client";

/** First error code per field, keyed like the server's `fields`. */
export function fieldErrors(issues: z.core.$ZodIssue[]): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const issue of issues) {
    const key = issue.path.join(".") || "form";
    errors[key] ??= issue.message;
  }
  return errors;
}

/** Turns a failed request into field codes plus one form-level code. */
export function requestErrors(error: unknown, unauthenticatedCode = "generic"): Record<string, string> {
  if (!(error instanceof ApiRequestError)) return { form: "generic" };
  const { status, code } = error.problem;
  const fields = error.fields;
  // Moderation (ADR 0016, 0066): say why and what happened, not which field.
  if (code === "content_blocked") {
    const action = fields.action ?? "blocked";
    const code = fields.reason ? `content.${action}.${fields.reason}` : `content.${action}`;
    // The end of a suspension rides along, so the message can say until when.
    return { form: fields.until ? `${code}@${fields.until}` : code };
  }
  if (code === "suspended") return { form: "suspended" };
  if (fields.person === "person.blocked") return { form: "person.blocked" };
  if (Object.keys(fields).length > 0) return fields;
  if (status === 0) return { form: "offline" };
  if (code === "rate_limited") return { form: "rate_limited" };
  if (code === "unauthenticated") return { form: unauthenticatedCode };
  return { form: "generic" };
}
