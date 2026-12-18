/**
 * Request and response shapes shared by the API Worker and the web app.
 * One source of truth: the API validates with these schemas, the web app types its calls with them.
 *
 * Validation messages are stable codes (e.g. "email.invalid"), not sentences, so every
 * client can show them in its own language. The web app's dictionaries translate them.
 */
import { z } from "zod";

const email = z.string().trim().toLowerCase().email("email.invalid").max(254, "email.tooLong");

const password = z.string().min(8, "password.tooShort").max(72, "password.tooLong");

const displayName = z.string().trim().min(1, "name.required").max(50, "name.tooLong");

export const signUpInput = z.object({ displayName, email, password });
export type SignUpInput = z.infer<typeof signUpInput>;

export const signInInput = z.object({
  email,
  password: z.string().min(1, "password.required").max(72, "password.tooLong"),
});
export type SignInInput = z.infer<typeof signInInput>;

export const updateProfileInput = z
  .object({
    displayName: displayName.optional(),
    bio: z.string().trim().max(280, "bio.tooLong").optional(),
  })
  .refine((value) => value.displayName !== undefined || value.bio !== undefined, {
    message: "profile.nothingToUpdate",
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

/** Every validation and field code the API can return. */
export type FieldErrorCode =
  | "name.required"
  | "name.tooLong"
  | "email.invalid"
  | "email.tooLong"
  | "email.taken"
  | "password.required"
  | "password.tooShort"
  | "password.tooLong"
  | "bio.tooLong"
  | "profile.nothingToUpdate"
  | "body.invalid"
  | "car.make.required"
  | "car.make.tooLong"
  | "car.model.required"
  | "car.model.tooLong"
  | "car.year.invalid"
  | "car.nickname.tooLong"
  | "garage.full"
  | "photo.type"
  | "photo.tooBig"
  | "vin.invalid";

// ---------------------------------------------------------------- garage

/** The makes most people pick, offered first. Anything else can be typed. */
export const POPULAR_MAKES = [
  "Toyota",
  "Hyundai",
  "Kia",
  "Nissan",
  "Honda",
  "Mercedes-Benz",
  "BMW",
  "Volkswagen",
  "Ford",
  "Chevrolet",
  "Mitsubishi",
  "Lexus",
  "Mazda",
  "Audi",
  "Jeep",
  "Land Rover",
  "Porsche",
  "Subaru",
  "Peugeot",
  "Renault",
  "Tesla",
  "Volvo",
  "Dodge",
  "GMC",
  "Suzuki",
  "Skoda",
  "Fiat",
  "Jaguar",
  "Infiniti",
  "Genesis",
  "BYD",
  "Chery",
  "Geely",
  "MG",
] as const;

export const MAX_CARS_PER_GARAGE = 5;
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
export const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

export const carInput = z.object({
  make: z.string().trim().min(1, "car.make.required").max(40, "car.make.tooLong"),
  model: z.string().trim().min(1, "car.model.required").max(60, "car.model.tooLong"),
  year: z.coerce
    .number({ message: "car.year.invalid" })
    .int("car.year.invalid")
    .min(1900, "car.year.invalid")
    // Checked at call time: Workers report 1970 at start-up, so a module-level "this year" is wrong.
    .refine((year) => year <= new Date().getUTCFullYear() + 1, "car.year.invalid"),
  nickname: z
    .string()
    .trim()
    .max(40, "car.nickname.tooLong")
    .optional()
    .transform((value) => (value ? value : undefined)),
});
export type CarInput = z.infer<typeof carInput>;

export const updateCarInput = carInput.partial();
export type UpdateCarInput = z.infer<typeof updateCarInput>;

export interface Car {
  id: string;
  ownerId: string;
  make: string;
  model: string;
  year: number;
  nickname: string | null;
  /** Path to the photo, served by the API, or null. */
  photoUrl: string | null;
  createdAt: string;
}

/** What a VIN tells us; every field may be missing for older or non-US cars. */
export interface VinDetails {
  vin: string;
  make: string | null;
  model: string | null;
  year: number | null;
}
