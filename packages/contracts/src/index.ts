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
  followersCount: number;
  followingCount: number;
  /** Whether the person asking follows this profile (false on your own profile). */
  followedByMe: boolean;
  /** Profile picture, or null for the letter circle. */
  avatarUrl: string | null;
}

/** A person in a followers or following list. */
export interface PersonSummary {
  id: string;
  username: string;
  displayName: string;
}

export interface PeoplePage {
  items: PersonSummary[];
  nextCursor: string | null;
}

export interface FollowState {
  followersCount: number;
  followedByMe: boolean;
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
  | "vin.invalid"
  | "listing.category.required"
  | "listing.car.required"
  | "listing.car.notYours"
  | "listing.car.alreadyListed"
  | "listing.kind.required"
  | "listing.price.invalid"
  | "listing.currency.invalid"
  | "listing.rentPeriod.required"
  | "listing.city.required"
  | "listing.city.tooLong"
  | "listing.description.tooLong"
  | "listing.closed"
  | "listing.ownListing"
  | "listing.title.required"
  | "listing.title.tooLong"
  | "listing.partType.required"
  | "listing.condition.required"
  | "listing.fits.tooLong"
  | "listing.phone.invalid"
  | "listing.photos.full"
  | "passkey.failed"
  | "passkey.cancelled"
  | "passkey.expired"
  | "passkey.unknown"
  | "passkey.unsupported"
  | "google.failed"
  | "google.cancelled"
  | "google.emailNotVerified"
  | "google.accountExists"
  | "google.linkedElsewhere"
  | "message.required"
  | "message.tooLong"
  | "post.empty"
  | "post.body.tooLong"
  | "post.photos.full"
  | "post.car.notYours"
  | "comment.required"
  | "comment.tooLong"
  | "follow.self"
  | "comment.parent";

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

// ---------------------------------------------------------------- marketplace

export const CURRENCIES = [
  "JOD",
  "SAR",
  "AED",
  "KWD",
  "QAR",
  "BHD",
  "OMR",
  "EGP",
  "USD",
  "EUR",
  "GBP",
] as const;
export type Currency = (typeof CURRENCIES)[number];
export const RENT_PERIODS = ["day", "week", "month"] as const;
export type RentPeriod = (typeof RENT_PERIODS)[number];
export type ListingKind = "sale" | "rent";
export type ListingCategory = "car" | "part";
export const PART_TYPES = [
  "wheels",
  "body",
  "engine",
  "gearbox",
  "interior",
  "electronics",
  "lights",
  "other",
] as const;
export type PartType = (typeof PART_TYPES)[number];
export type PartCondition = "new" | "used";
export const MAX_LISTING_PHOTOS = 8;

const price = z.coerce
  .number({ message: "listing.price.invalid" })
  .int("listing.price.invalid")
  .positive("listing.price.invalid")
  .max(100_000_000, "listing.price.invalid");

const city = z.string().trim().min(1, "listing.city.required").max(60, "listing.city.tooLong");
const optionalText = (max: number, code: FieldErrorCode) =>
  z
    .string()
    .trim()
    .max(max, code)
    .optional()
    .transform((value) => (value ? value : undefined));
const description = optionalText(2000, "listing.description.tooLong");
/** Digits with an optional leading +, spaces and dashes allowed while typing; stored without them. */
const phone = z
  .string()
  .trim()
  .optional()
  .transform((value) => (value ? value.replace(/[\s-]/g, "") : undefined))
  .refine((value) => value === undefined || /^\+?[0-9]{7,15}$/.test(value), "listing.phone.invalid");

const common = {
  price,
  currency: z.enum(CURRENCIES, { message: "listing.currency.invalid" }),
  city,
  description,
  phone,
  /** The seller also answers on WhatsApp at that number. */
  whatsapp: z.boolean().optional().default(false),
};

const carListing = z
  .object({
    category: z.literal("car"),
    carId: z.string().min(1, "listing.car.required"),
    kind: z.enum(["sale", "rent"], { message: "listing.kind.required" }),
    rentPeriod: z.enum(RENT_PERIODS).optional(),
    ...common,
  })
  .refine((value) => value.kind === "sale" || value.rentPeriod !== undefined, {
    message: "listing.rentPeriod.required",
    path: ["rentPeriod"],
  });

const partListing = z.object({
  category: z.literal("part"),
  title: z.string().trim().min(2, "listing.title.required").max(80, "listing.title.tooLong"),
  partType: z.enum(PART_TYPES, { message: "listing.partType.required" }),
  condition: z.enum(["new", "used"], { message: "listing.condition.required" }),
  fitsMake: optionalText(40, "listing.fits.tooLong"),
  fitsModel: optionalText(40, "listing.fits.tooLong"),
  ...common,
});

export const listingInput = z.discriminatedUnion("category", [carListing, partListing], {
  message: "listing.category.required",
});
export type ListingInput = z.infer<typeof listingInput>;

export const updateListingInput = z.object({
  price: price.optional(),
  city: city.optional(),
  description,
  phone,
  whatsapp: z.boolean().optional(),
});
export type UpdateListingInput = z.infer<typeof updateListingInput>;

export const messageInput = z.object({
  body: z.string().trim().min(1, "message.required").max(1000, "message.tooLong"),
});
export type MessageInput = z.infer<typeof messageInput>;

export interface Listing {
  id: string;
  category: ListingCategory;
  kind: ListingKind;
  title: string;
  price: number;
  currency: Currency;
  rentPeriod: RentPeriod | null;
  city: string;
  description: string | null;
  /** Only sent to signed-in people; null when the seller prefers messages. */
  phone: string | null;
  whatsapp: boolean;
  status: "active" | "closed";
  seller: { id: string; name: string };
  /** Car listings: the car as it is now in the seller's garage. */
  car: Car | null;
  /** Part listings. */
  part: {
    type: PartType;
    condition: PartCondition;
    fitsMake: string | null;
    fitsModel: string | null;
  } | null;
  /** Gallery in order; the first one is the cover. */
  photoUrls: string[];
  createdAt: string;
}

export interface ListingPage {
  items: Listing[];
  /** Pass back as `cursor` for the next page; null on the last page. */
  nextCursor: string | null;
}

export interface Conversation {
  id: string;
  listingId: string;
  listingTitle: string;
  /** The other person in the conversation. */
  with: { id: string; name: string };
  myRole: "buyer" | "seller";
  lastMessage: { body: string; fromMe: boolean; at: string };
  unread: boolean;
}

export interface Message {
  id: string;
  fromMe: boolean;
  body: string;
  createdAt: string;
}

// ---------------------------------------------------------------- easy sign-in

/** A passkey saved on one of the person's devices or password managers. */
export interface Passkey {
  id: string;
  /** Where it was created, like "iPhone" or "Windows PC". */
  name: string;
  /** Synced to the person's other devices (iCloud Keychain, Google Password Manager…). */
  synced: boolean;
  createdAt: string;
  lastUsedAt: string | null;
}

export const googleSignInInput = z.object({
  idToken: z.string().min(20, "google.failed").max(8000, "google.failed"),
});
export type GoogleSignInInput = z.infer<typeof googleSignInInput>;

// ---------------------------------------------------------------- posts and feed

export const MAX_POST_PHOTOS = 4;
export const MAX_POST_CHARS = 2000;
export const MAX_COMMENT_CHARS = 1000;

const postBody = z
  .string()
  .trim()
  .max(MAX_POST_CHARS, "post.body.tooLong")
  .optional()
  .transform((value) => (value ? value : undefined));

/**
 * A new post: words, photos or both. Photos travel in the same request (multipart form), so the
 * rule "words or at least one photo" is checked with the photo count.
 */
export const postInput = z.object({
  body: postBody,
  carId: z
    .string()
    .trim()
    .max(64, "post.car.notYours")
    .optional()
    .transform((value) => (value ? value : undefined)),
});
export type PostInput = z.infer<typeof postInput>;

export const updatePostInput = z.object({ body: z.string().trim().max(MAX_POST_CHARS, "post.body.tooLong") });
export type UpdatePostInput = z.infer<typeof updatePostInput>;

export const commentInput = z.object({
  body: z.string().trim().min(1, "comment.required").max(MAX_COMMENT_CHARS, "comment.tooLong"),
  /** Answering another comment (one level of replies). */
  parentId: z.string().max(64).optional(),
  /** People @mentioned in the comment, picked from suggestions; each gets an alert. */
  mentions: z.array(z.string().max(64)).max(10).optional(),
});

export const updateCommentInput = z.object({
  body: z.string().trim().min(1, "comment.required").max(MAX_COMMENT_CHARS, "comment.tooLong"),
});
export type UpdateCommentInput = z.infer<typeof updateCommentInput>;

export const pinInput = z.object({ commentId: z.string().max(64).nullable() });
export type CommentInput = z.infer<typeof commentInput>;

/** "post": written by a person. "car_added": made by Revo when someone adds a car to their garage. */
export type PostKind = "post" | "car_added";

export interface Post {
  id: string;
  kind: PostKind;
  /** Name as it was when the post was made. */
  author: { id: string; name: string };
  body: string | null;
  /** Gallery in order. */
  photoUrls: string[];
  /** The car the post is about: its title when posted, and its garage photo now (if it still has one). */
  car: { id: string; title: string; photoUrl: string | null } | null;
  likeCount: number;
  commentCount: number;
  likedByMe: boolean;
  createdAt: string;
  editedAt: string | null;
}

export interface PostPage {
  items: Post[];
  /** Pass back as `cursor` for the next page; null on the last page. */
  nextCursor: string | null;
}

export interface LikeState {
  likeCount: number;
  likedByMe: boolean;
}

export interface PostComment {
  id: string;
  postId: string;
  /** Set on replies: the comment they answer. */
  parentId: string | null;
  author: { id: string; name: string };
  body: string;
  createdAt: string;
  editedAt: string | null;
  likeCount: number;
  likedByMe: boolean;
  /** Pinned to the top by the post's author. */
  pinned: boolean;
  /** Only the writer may edit. */
  canEdit: boolean;
  /** The comment's writer and the post's author may delete it. */
  canDelete: boolean;
  /** Replies, oldest first (top-level comments only). */
  replies: PostComment[];
}

export interface CommentPage {
  /** The post's author may pin one comment. */
  canPin: boolean;
  items: PostComment[];
  nextCursor: string | null;
}

// ---------------------------------------------------------------- alerts

export type AlertKind = "like" | "comment" | "follow" | "reply" | "mention";

/** "Rami liked your post", "Dana commented: …", "Fadi started following you". */
export interface Alert {
  id: string;
  kind: AlertKind;
  actor: { id: string; name: string };
  /** The post it is about (likes and comments). */
  postId: string | null;
  /** The start of the comment, for comments. */
  snippet: string | null;
  createdAt: string;
  read: boolean;
}

export interface AlertPage {
  items: Alert[];
  nextCursor: string | null;
}
