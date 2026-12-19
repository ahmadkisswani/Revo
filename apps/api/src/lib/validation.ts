import type * as z from "zod/mini";
import { ApiError } from "./errors";

/** Parses a JSON body with a contract schema; failures become a 400 with per-field messages. */
export async function parseBody<T extends z.ZodMiniType>(request: Request, schema: T): Promise<z.infer<T>> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw ApiError.validation({ body: "body.invalid" });
  }
  return parseValue(body, schema);
}

/** Validates any value (a JSON body, form fields) with a contract schema, the same way. */
export function parseValue<T extends z.ZodMiniType>(value: unknown, schema: T): z.infer<T> {
  const result = schema.safeParse(value);
  if (!result.success) {
    const fields: Record<string, string> = {};
    for (const issue of result.error.issues) {
      const key = issue.path.join(".") || "body";
      fields[key] ??= issue.message;
    }
    throw ApiError.validation(fields);
  }
  return result.data;
}
