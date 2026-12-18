/**
 * Request and response shapes shared by the API Worker and the web app.
 * One source of truth: the API validates with these schemas, the web app types its calls with them.
 */
import { z } from "zod";

const email = z
  .string()
  .trim()
  .toLowerCase()
  .email("Enter a valid email address")
  .max(254, "Email is too long");

const password = z.string().min(8, "Use at least 8 characters").max(72, "Use at most 72 characters");

const displayName = z.string().trim().min(1, "Enter your name").max(50, "Keep your name under 50 characters");

export const signUpInput = z.object({ displayName, email, password });
export type SignUpInput = z.infer<typeof signUpInput>;

export const signInInput = z.object({ email, password: z.string().min(1, "Enter your password").max(72) });
export type SignInInput = z.infer<typeof signInInput>;

export const updateProfileInput = z
  .object({
    displayName: displayName.optional(),
    bio: z.string().trim().max(280, "Keep your bio under 280 characters").optional(),
  })
  .refine((value) => value.displayName !== undefined || value.bio !== undefined, {
    message: "Nothing to update",
  });
export type UpdateProfileInput = z.infer<typeof updateProfileInput>;

/** The signed-in account. Email is only ever returned to its owner. */
export interface SessionUser {
  id: string;
  username: string;
  displayName: string;
  email: string;
}

export interface Profile {
  id: string;
  username: string;
  displayName: string;
  bio: string | null;
  joinedAt: string;
}

/** Every error has this shape (RFC 9457 problem details, plus a stable code). */
export interface ApiProblem {
  type: string;
  title: string;
  status: number;
  code: ApiErrorCode;
  detail?: string;
  requestId?: string;
  fields?: Record<string, string>;
}

export type ApiErrorCode =
  | "validation_failed"
  | "unauthenticated"
  | "forbidden"
  | "not_found"
  | "conflict"
  | "rate_limited"
  | "internal";

/** Header every state-changing request from the web app must carry (CSRF defence). */
export const CLIENT_HEADER = "X-Revo-Client";
export const CLIENT_HEADER_VALUE = "web";
