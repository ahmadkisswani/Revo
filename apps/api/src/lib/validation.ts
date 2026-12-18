import type { z } from "zod";
import { ApiError } from "./errors";

/** Parses a JSON body with a contract schema; failures become a 400 with per-field messages. */
export async function parseBody<T extends z.ZodType>(request: Request, schema: T): Promise<z.infer<T>> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw ApiError.validation({ body: "Send a JSON body" });
  }
  const result = schema.safeParse(body);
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
