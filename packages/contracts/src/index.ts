/**
 * Request and response shapes shared by the API Worker and the web app.
 * One source of truth: the API validates with these schemas, the web app types its calls with them.
 *
 * Validation messages are stable codes (e.g. "email.invalid"), not sentences, so every
 * client can show them in its own language. The web app's dictionaries translate them.
 */
// zod/mini: the same rules with a much smaller download for the app (about 7 KB instead of 90 KB
// compressed). Checks run in the order listed; trim and lowercase change the value first.
import * as z from "zod/mini";

/** Words with trimming, then a length check, all with Revo's error codes. */
const text = (min: number, max: number, minCode: string, maxCode: string) =>
  z.string().check(z.trim(), z.minLength(min, minCode), z.maxLength(max, maxCode));
/** Optional words: empty becomes "not given". */
const optionalText = (max: number, code: string) =>
  z.optional(
    z.pipe(
      z.string().check(z.trim(), z.maxLength(max, code)),
      z.transform((value) => (value ? value : undefined)),
    ),
  );
/** A whole number from a form field (text or number). */
const wholeNumber = (code: string) =>
  z.coerce.number({ message: code }).check(z.refine((n) => Number.isInteger(n), code));

const email = z
  .string()
  .check(
    z.trim(),
    z.toLowerCase(),
    z.maxLength(254, "email.tooLong"),
    z.regex(z.regexes.email, "email.invalid"),
  );

const password = z.string().check(z.minLength(8, "password.tooShort"), z.maxLength(72, "password.tooLong"));

const displayName = text(1, 50, "name.required", "name.tooLong");

export const signUpInput = z.object({
  displayName,
  email,
  password,
  /** "Let people without Revo open my shared links" as ticked at sign-up (ADR 0073). */
  publicLinks: z.optional(z.boolean()),
});
export type SignUpInput = z.infer<typeof signUpInput>;

export const signInInput = z.object({
  email,
  password: z.string().check(z.minLength(1, "password.required"), z.maxLength(72, "password.tooLong")),
});
export type SignInInput = z.infer<typeof signInInput>;

/** The 6-digit code Revo emails to confirm an address or reset a password. */
export const EMAIL_CODE_LENGTH = 6;
const emailCode = z.string().check(z.trim(), z.regex(/^\d{6}$/, "code.invalid"));

export const verifyEmailInput = z.object({ code: emailCode });
export type VerifyEmailInput = z.infer<typeof verifyEmailInput>;

export const forgotPasswordInput = z.object({ email });
export type ForgotPasswordInput = z.infer<typeof forgotPasswordInput>;

export const resetPasswordInput = z.object({ email, code: emailCode, password });
export type ResetPasswordInput = z.infer<typeof resetPasswordInput>;

export const updateProfileInput = z
  .object({
    displayName: z.optional(displayName),
    bio: z.optional(z.string().check(z.trim(), z.maxLength(280, "bio.tooLong"))),
  })
  .check(
    z.refine((value) => value.displayName !== undefined || value.bio !== undefined, {
      message: "profile.nothingToUpdate",
    }),
  );
export type UpdateProfileInput = z.infer<typeof updateProfileInput>;

/** The signed-in account. Email is only ever returned to its owner. */
export interface SessionUser {
  id: string;
  username: string;
  displayName: string;
  email: string;
  /** False until the person types the code Revo emailed them (Google sign-ups start true). */
  emailVerified: boolean;
  /** Set while the account is suspended for breaking the rules (a far-future date is a ban). */
  suspendedUntil: string | null;
  /** Can open the admin dashboard (ADR 0025). */
  isAdmin?: boolean;
  /** super: set on the server, manages admins. admin: added by the super admin (ADR 0048). */
  adminRole?: AdminRole | null;
}

export type AdminRole = "super" | "admin";

// ---------------------------------------------------------------- search (ADR 0017)

/** A person in search results. */
export interface PersonResult extends PersonSummary {
  bio: string | null;
  avatarUrl: string | null;
  followersCount: number;
}

/** "all" shows a few of each; one kind shows a full page with "more". */
export type SearchTab = "all" | "posts" | "people" | "listings";

export interface SearchResults {
  posts: Post[];
  people: PersonResult[];
  listings: Listing[];
  /** Set when one kind is searched and there are more results. */
  nextCursor: string | null;
}

export const SEARCH_MIN_CHARS = 2;
export const SEARCH_MAX_CHARS = 100;

// ---------------------------------------------------------------- moderation (ADR 0016)

/**
 * Why something was not published: bad words, or what the AI found. Bullying ("harassment"),
 * threats and self-harm instructions are checked before posting too (ADR 0066).
 */
export type ModerationCategory =
  "words" | "hate" | "sexual" | "child" | "violence" | "harassment" | "threat" | "self-harm";

/** Where the text or photo was going to be published; kept on the strike (ADR 0066). */
export type ModerationPlace =
  "post" | "comment" | "message" | "group" | "listing" | "person" | "car" | "note";

/** What happened to the account: just blocked, a warning, or a suspension. */
export type ModerationAction = "blocked" | "warning" | "suspended";

export type ModerationResult =
  { ok: true } | { ok: false; category: ModerationCategory; action: ModerationAction; until: string | null };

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
  /** Whether the person asking has blocked this profile (ADR 0018). */
  blockedByMe: boolean;
  /** Profile picture, or null for the letter circle. */
  avatarUrl: string | null;
  /** Their posts (not in groups): on profile pages only. */
  postsCount?: number;
  /** This is the person asking (GET /people/me and /people/id/:id; ADR 0054). */
  isMe?: boolean;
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
  | "content_blocked"
  | "suspended"
  | "validation_failed"
  | "unauthenticated"
  | "forbidden"
  | "not_found"
  | "conflict"
  | "rate_limited"
  /** A feature needs one detail first (birth year); `fields` names it (ADR 0039). */
  | "details_needed"
  | "internal";

/** Header every state-changing request from the web app must carry (CSRF defence). */
export const CLIENT_HEADER = "X-Revo-Client";

/**
 * Phone apps (ADR 0026, 0074): send `X-Revo-Session: token` when signing in to get tokens in the
 * answer instead of a cookie, then send `Authorization: Bearer <access token>` on every request.
 */
export const SESSION_MODE_HEADER = "X-Revo-Session";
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
  | "comment.parent"
  | "person.blocked"
  | "code.invalid"
  | "code.wrong"
  | "code.expired"
  | "code.tooMany"
  | "code.wait";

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
  make: text(1, 40, "car.make.required", "car.make.tooLong"),
  model: text(1, 60, "car.model.required", "car.model.tooLong"),
  year: wholeNumber("car.year.invalid").check(
    z.gte(1900, "car.year.invalid"),
    // Checked at call time: Workers report 1970 at start-up, so a module-level "this year" is wrong.
    z.refine((year) => year <= new Date().getUTCFullYear() + 1, "car.year.invalid"),
  ),
  nickname: optionalText(40, "car.nickname.tooLong"),
});
export type CarInput = z.infer<typeof carInput>;

export const updateCarInput = z.partial(carInput);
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
  /** The person asking owns this car (set by the garage endpoints; ADR 0054). */
  mine?: boolean;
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

const price = wholeNumber("listing.price.invalid").check(
  z.positive("listing.price.invalid"),
  z.lte(100_000_000, "listing.price.invalid"),
);

const city = text(1, 60, "listing.city.required", "listing.city.tooLong");
const description = optionalText(2000, "listing.description.tooLong");
/** Digits with an optional leading +, spaces and dashes allowed while typing; stored without them. */
const phone = z
  .pipe(
    z.optional(z.string().check(z.trim())),
    z.transform((value) => (value ? value.replace(/[\s-]/g, "") : undefined)),
  )
  .check(z.refine((value) => value === undefined || /^\+?[0-9]{7,15}$/.test(value), "listing.phone.invalid"));

const common = {
  price,
  currency: z.enum(CURRENCIES, { message: "listing.currency.invalid" }),
  city,
  description,
  phone,
  /** The seller also answers on WhatsApp at that number. */
  whatsapp: z._default(z.boolean(), false),
};

const carListing = z
  .object({
    category: z.literal("car"),
    carId: z.string().check(z.minLength(1, "listing.car.required")),
    kind: z.enum(["sale", "rent"], { message: "listing.kind.required" }),
    rentPeriod: z.optional(z.enum(RENT_PERIODS)),
    ...common,
  })
  .check(
    z.refine((value) => value.kind === "sale" || value.rentPeriod !== undefined, {
      message: "listing.rentPeriod.required",
      path: ["rentPeriod"],
    }),
  );

const partListing = z.object({
  category: z.literal("part"),
  title: text(2, 80, "listing.title.required", "listing.title.tooLong"),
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
  price: z.optional(price),
  city: z.optional(city),
  description,
  phone,
  whatsapp: z.optional(z.boolean()),
});
export type UpdateListingInput = z.infer<typeof updateListingInput>;

export const messageInput = z.object({
  body: text(1, 1000, "message.required", "message.tooLong"),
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
  /** The person asking is the seller: they edit and close it; others save, message and report (ADR 0054). */
  mine: boolean;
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
  with: { id: string; name: string; avatarUrl?: string | null };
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
  idToken: z.string().check(z.minLength(20, "google.failed"), z.maxLength(8000, "google.failed")),
});
export type GoogleSignInInput = z.infer<typeof googleSignInInput>;

// ---------------------------------------------------------------- posts and feed

export const MAX_POST_PHOTOS = 4;
export const MAX_POST_CHARS = 2000;
export const MAX_COMMENT_CHARS = 1000;

const postBody = optionalText(MAX_POST_CHARS, "post.body.tooLong");

/**
 * A new post: words, photos or both. Photos travel in the same request (multipart form), so the
 * rule "words or at least one photo" is checked with the photo count.
 */
export const postInput = z.object({
  body: postBody,
  carId: optionalText(64, "post.car.notYours"),
  /** Post in a group you're a member of (ADR 0030). */
  groupId: optionalText(64, "post.group.notMember"),
  /** Ask the community (ADR 0033): a question, and the car make it is about. */
  question: z.optional(z.boolean()),
  topic: optionalText(40, "post.topic.long"),
});
export type PostInput = z.infer<typeof postInput>;

export const updatePostInput = z.object({
  body: z.string().check(z.trim(), z.maxLength(MAX_POST_CHARS, "post.body.tooLong")),
});
export type UpdatePostInput = z.infer<typeof updatePostInput>;

const commentBody = text(1, MAX_COMMENT_CHARS, "comment.required", "comment.tooLong");

export const commentInput = z.object({
  /** May be empty when a GIF is sent. */
  body: z.string().check(z.trim(), z.maxLength(MAX_COMMENT_CHARS, "comment.tooLong")),
  /** A GIPHY id (ADR 0034). */
  gif: z.optional(z.string().check(z.maxLength(40))),
  /** Answering another comment (one level of replies). */
  parentId: z.optional(z.string().check(z.maxLength(64))),
  /** People @mentioned in the comment, picked from suggestions; each gets an alert. */
  mentions: z.optional(z.array(z.string().check(z.maxLength(64))).check(z.maxLength(10))),
});

export const updateCommentInput = z.object({ body: commentBody });
export type UpdateCommentInput = z.infer<typeof updateCommentInput>;

/** Mark (or clear with null) the best answer to your question (ADR 0033). */
export const answerInput = z.object({
  commentId: z.nullable(z.string().check(z.minLength(1), z.maxLength(64))),
});

export const pinInput = z.object({ commentId: z.nullable(z.string().check(z.maxLength(64))) });
export type CommentInput = z.infer<typeof commentInput>;

/** "post": written by a person. "car_added": made by Revo when someone adds a car to their garage. */
export type PostKind = "post" | "car_added";

export interface Post {
  id: string;
  kind: PostKind;
  /** The group it was posted in, or null. */
  groupId?: string | null;
  /** Ask the community (ADR 0033). */
  question?: boolean;
  /** The best answer's comment id, once the person who asked chose one. */
  answerId?: string | null;
  topic?: string | null;
  /** Name as it was when the post was made. */
  /** avatarUrl: their profile picture, sent along so the app needs no extra request (null: none). */
  author: { id: string; name: string; avatarUrl?: string | null };
  body: string | null;
  /** Gallery in order. */
  photoUrls: string[];
  /** The car the post is about: its title when posted, and its garage photo now (if it still has one). */
  car: { id: string; title: string; photoUrl: string | null } | null;
  likeCount: number;
  commentCount: number;
  likedByMe: boolean;
  /** Bookmarked by me (private to me). */
  savedByMe: boolean;
  createdAt: string;
  editedAt: string | null;
  /** A shared post or listing shown as a card (ADR 0051); available is false when the reader can't see it. */
  shared?: SharedRef | null;
  /** The person asking wrote it (ADR 0054). */
  mine: boolean;
  /** Only the author may edit. */
  canEdit: boolean;
  /** The author, or a moderator of the group it's in, may delete it. */
  canDelete: boolean;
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
  /** avatarUrl: their profile picture, sent along so the app needs no extra request (null: none). */
  author: { id: string; name: string; avatarUrl?: string | null };
  body: string;
  createdAt: string;
  editedAt: string | null;
  likeCount: number;
  likedByMe: boolean;
  /** Pinned to the top by the post's author. */
  pinned: boolean;
  /** The best answer to a question (ADR 0033). */
  best?: boolean;
  gif?: { url: string; width: number; height: number } | null;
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

export type AlertKind =
  "like" | "comment" | "follow" | "reply" | "mention" | "group_invite" | "group_request";

/** "Rami liked your post", "Dana commented: …", "Fadi started following you". */
export interface Alert {
  id: string;
  kind: AlertKind;
  actor: { id: string; name: string; avatarUrl?: string | null };
  /** The post it is about (likes and comments). */
  postId: string | null;
  /** Group invites and requests (ADR 0035). */
  group?: { id: string; name: string } | null;
  /** The start of the comment, for comments. */
  snippet: string | null;
  createdAt: string;
  read: boolean;
}

export interface AlertPage {
  items: Alert[];
  nextCursor: string | null;
}

/** Time on screen, sent by the app in small batches (For you, ADR 0023). */
export const viewsInput = z.object({
  views: z
    .array(
      z.object({
        postId: z.string().check(z.minLength(1, "views.invalid"), z.maxLength(64, "views.invalid")),
        /** How long at least 60% of the post was on screen, in milliseconds. */
        ms: z
          .number()
          .check(z.int("views.invalid"), z.gte(0, "views.invalid"), z.lte(600_000, "views.invalid")),
        /** The post's own page was opened. */
        opened: z.optional(z.boolean()),
      }),
    )
    .check(z.minLength(1, "views.invalid"), z.maxLength(100, "views.tooMany")),
});
export type ViewsInput = z.infer<typeof viewsInput>;

/** Why someone is suggested to follow. */
export type SuggestionReason =
  | { kind: "friends"; via: string; count: number }
  | { kind: "car"; car: string }
  | { kind: "taste" }
  | { kind: "popular" };

/** A person to follow, with the reason shown under their name. */
export interface Suggestion extends PersonResult {
  reason: SuggestionReason;
}

/** A count per day (YYYY-MM-DD), for the admin dashboard (ADR 0025). */
export interface DayCount {
  day: string;
  n: number;
}

/** The admin dashboard: last 30 days of users, places, devices, content and health. */
export interface AdminOverview {
  generatedAt: string;
  users: {
    total: number;
    today: number;
    week: number;
    month: number;
    signUps: DayCount[];
    active: DayCount[];
  };
  countries: { name: string; n: number }[];
  platforms: { name: string; n: number }[];
  apps: { name: string; n: number }[];
  content: {
    posts: DayCount[];
    likes: DayCount[];
    comments: DayCount[];
    listings: DayCount[];
    messages: DayCount[];
  };
  /** Size of each database in bytes (each D1 database can hold up to 10 GB). */
  databases: { name: string; bytes: number }[];
  /** Per hour, last 48 hours. Requests are estimated from a 1-in-100 sample. */
  health: { hour: string; requests: number; errors: number; avgMs: number }[];
  /** The numbers the dashboard shows, worked out by the API (ADR 0052). */
  analysis: AdminAnalysis;
}

/** Private messages (ADR 0029). */
export const MAX_CHAT_TEXT = 2000;
export const MAX_CHAT_PHOTOS = 4;
export const MAX_VOICE_BYTES = 2 * 1024 * 1024;
export const MAX_VOICE_MS = 120_000;

/** A GIF from GIPHY (ADR 0034). */
export interface Gif {
  id: string;
  url: string;
  previewUrl: string;
  width: number;
  height: number;
  title: string;
}

export interface ChatMedia {
  /** post / listing: a shared post or Market listing, shown as a card (ADR 0040). */
  kind: "photo" | "voice" | "gif" | "post" | "listing";
  /** Address to load it from (only the two people in the chat can); for shares, the app page. */
  url: string;
  /** Shares: the post or listing id. */
  id?: string;
  /** Voice notes: length in milliseconds. */
  ms?: number;
  /** GIFs: size, so the space is kept while it loads. */
  width?: number;
  height?: number;
  /** Voice notes: loudness bars for the waveform, 0–31 each (ADR 0037). */
  peaks?: number[];
}

/** The quick reactions on a chat message (ADR 0037). */
export const CHAT_REACTIONS = ["❤️", "😂", "😮", "😢", "😡", "👍"] as const;
export const MAX_VOICE_PEAKS = 48;

export interface ChatMessage {
  id: string;
  senderId: string;
  body: string;
  media: ChatMedia[];
  /** Who reacted with what (one each). */
  reactions?: { emoji: string; accountId: string }[];
  createdAt: string;
  /** Sent by the person asking (ADR 0054). */
  mine?: boolean;
  /** The person asking's own reaction, or null (in a chat's messages; ADR 0054). */
  myReaction?: string | null;
}

export interface ChatSummary {
  id: string;
  with: { id: string; name: string; avatarUrl: string | null };
  /** open; request: someone you don't follow wrote first; declined. */
  status: "open" | "request" | "declined";
  /** True when the other person asked to chat and you haven't answered yet. */
  needsAnswer: boolean;
  lastAt: string;
  preview: string;
  /** The newest message is mine (the list shows "You: …"). */
  lastFromMe?: boolean;
  unread: boolean;
}

export interface ChatThread {
  chat: ChatSummary;
  /** Oldest first. */
  items: ChatMessage[];
  nextCursor: string | null;
  /** When the other person last read the chat (for "Seen"). */
  otherReadAt: string | null;
}

/** Groups (ADR 0030). */
export type GroupRole = "owner" | "moderator" | "member";
export type GroupStatus = "active" | "pending" | "invited" | "banned";

export interface Group {
  id: string;
  name: string;
  about: string;
  rules: string;
  make: string | null;
  model: string | null;
  visibility: "public" | "private";
  photoUrl: string | null;
  memberCount: number;
  createdAt: string;
  /** You in this group, or null if you're not in it. */
  /**
   * muted: muted right now; canModerate: an active owner or moderator, who edits the group and
   * sees requests and bans (ADR 0054).
   */
  me: {
    role: GroupRole;
    status: GroupStatus;
    mutedUntil: string | null;
    muted?: boolean;
    canModerate?: boolean;
  } | null;
  /** Whether you can see its posts (public, or you're a member). */
  canRead: boolean;
}

export interface GroupMember {
  id: string;
  name: string;
  avatarUrl: string | null;
  role: GroupRole;
  status: GroupStatus;
  mutedUntil: string | null;
  /** Muted right now (ADR 0054). */
  muted?: boolean;
  /** What the person asking may do to this member, in menu order; empty: nothing (ADR 0054). */
  actions?: GroupMemberAction[];
}

/** Things moderators (and the owner) do to someone in a group. */
export type GroupModAction =
  | "approve"
  | "reject"
  | "invite"
  | "remove"
  | "ban"
  | "unban"
  | "mute"
  | "unmute"
  | "moderator"
  | "member"
  | "owner";
/** What can be done to someone already in the member lists (inviting is for people outside). */
export type GroupMemberAction = Exclude<GroupModAction, "invite">;

const groupText = (max: number) => z.optional(z.string().check(z.trim(), z.maxLength(max, "group.tooLong")));
export const groupInput = z.object({
  name: z.string().check(z.trim(), z.minLength(3, "group.name.short"), z.maxLength(60, "group.name.long")),
  about: groupText(1000),
  rules: groupText(2000),
  make: groupText(40),
  model: groupText(40),
  visibility: z.enum(["public", "private"]),
});
export type GroupInput = z.infer<typeof groupInput>;
export const groupUpdateInput = z.partial(groupInput);
export type GroupUpdateInput = z.infer<typeof groupUpdateInput>;

/** Reports and appeals (ADR 0031). */
export const REPORT_KINDS = ["post", "comment", "listing", "person", "group", "message"] as const;
export const REPORT_REASONS = ["spam", "hate", "harassment", "sexual", "violence", "scam", "other"] as const;
export const reportInput = z.object({
  kind: z.enum(REPORT_KINDS),
  targetId: z.string().check(z.minLength(1, "report.target"), z.maxLength(64, "report.target")),
  /** For a comment: its post. For a message: its chat. */
  parentId: z.optional(z.string().check(z.maxLength(64, "report.target"))),
  reason: z.enum(REPORT_REASONS),
  note: z.optional(z.string().check(z.trim(), z.maxLength(500, "report.note.long"))),
});
export type ReportInput = z.infer<typeof reportInput>;

export interface ReportGroup {
  kind: (typeof REPORT_KINDS)[number];
  targetId: string;
  parentId: string | null;
  ownerId: string;
  snippet: string;
  count: number;
  reasons: string[];
  firstAt: string;
  notes: string;
  /** What the AI check said (ADR 0046); null until it has looked. */
  ai: { verdict: "flagged" | "clean"; flags: string[] } | null;
}

export interface AppealItem {
  id: string;
  accountId: string;
  text: string;
  createdAt: string;
  suspendedUntil: string | null;
  strikes: number;
}

/** Phone notifications (ADR 0032). */
export const PUSH_KINDS = [
  "like",
  "comment",
  "reply",
  "mention",
  "follow",
  "message",
  "request",
  "group_invite",
  "group_request",
  "appeal",
  "best_answer",
  "admin",
  "moderation",
] as const;
export type PushKind = (typeof PUSH_KINDS)[number];
/** The switch in Settings that each kind belongs to ("account" can't be turned off). */
export const PUSH_GROUP: Record<
  PushKind,
  "likes" | "comments" | "follows" | "messages" | "groups" | "account"
> = {
  like: "likes",
  comment: "comments",
  reply: "comments",
  mention: "comments",
  follow: "follows",
  message: "messages",
  request: "messages",
  group_invite: "groups",
  group_request: "groups",
  appeal: "account",
  best_answer: "comments",
  admin: "account",
  moderation: "account",
};
export const pushPrefsInput = z.object({
  likes: z.boolean(),
  comments: z.boolean(),
  follows: z.boolean(),
  messages: z.boolean(),
  groups: z.boolean(),
  quiet: z.boolean(),
  quietFrom: z.number().check(z.int(), z.gte(0), z.lte(23)),
  quietTo: z.number().check(z.int(), z.gte(0), z.lte(23)),
  /** Minutes east of UTC (Amman is 180). */
  tzOffset: z.number().check(z.int(), z.gte(-720), z.lte(840)),
});
export type PushPrefs = z.infer<typeof pushPrefsInput>;
export const DEFAULT_PUSH_PREFS: PushPrefs = {
  likes: true,
  comments: true,
  follows: true,
  messages: true,
  groups: true,
  quiet: false,
  quietFrom: 23,
  quietTo: 7,
  tzOffset: 0,
};
export const pushSubscriptionInput = z.object({ endpoint: z.string().check(z.maxLength(1000)) });
/** What the phone shows when a push arrives. */
export interface PushLatest {
  kind: PushKind;
  actor: string;
  url: string;
  /** A group name, or "accepted"/"rejected" for an appeal. Never message text. */
  extra: string;
  at: string;
}
export * from "./tags";
export * from "./details";

/**
 * Share a post or Market listing (ADR 0040, 0051): into chats with up to 10 people and into up to
 * 5 of your groups, in one call, with a note. At least one person or group.
 */
export const MAX_SHARE_PEOPLE = 10;
export const MAX_SHARE_GROUPS = 5;
const shareId = z.string().check(z.minLength(1), z.maxLength(64));
export const shareInput = z
  .object({
    kind: z.enum(["post", "listing"], "share.kind"),
    id: z.string().check(z.minLength(1, "share.id"), z.maxLength(64, "share.id")),
    to: z.optional(z.array(shareId).check(z.maxLength(MAX_SHARE_PEOPLE, "share.tooMany"))),
    groups: z.optional(z.array(shareId).check(z.maxLength(MAX_SHARE_GROUPS, "share.tooManyGroups"))),
    note: z.optional(z.string().check(z.trim(), z.maxLength(500, "share.note"))),
  })
  .check(
    z.refine((value) => (value.to?.length ?? 0) + (value.groups?.length ?? 0) > 0, {
      message: "share.to",
      path: ["to"],
    }),
  );
export type ShareInput = z.infer<typeof shareInput>;
export interface ShareResult {
  sent: string[];
  /** Blocked, closed chats or people who no longer exist; the app marks them. */
  failed: string[];
  /** Only when groups were asked for (ADR 0051): group ids posted in, and the ones refused. */
  groups?: { sent: string[]; failed: string[] };
}

// ---------------------------------------------------------------- car notes (ADR 0049)

/** A short line someone shares for 24 hours, shown at the top of the Inbox. */
export const MAX_NOTE_LENGTH = 60;
export const noteInput = z.object({
  text: z.string().check(z.trim(), z.minLength(1, "note.empty"), z.maxLength(MAX_NOTE_LENGTH, "note.long")),
});
export interface Note {
  author: { id: string; name: string; avatarUrl: string | null };
  text: string;
  createdAt: string;
  expiresAt: string;
  mine: boolean;
}

// ---------------------------------------------------------------- share into groups (ADR 0051)

/** What a shared post or listing points at, checked with the reader's own rights. */
export interface SharedRef {
  kind: "post" | "listing";
  id: string;
  /** The app page. */
  url: string;
  /** False when it was deleted, hidden, is in a private group, or its author blocked you. */
  available: boolean;
}

/** Who the share sheet offers: GET /api/v1/chats/share/targets?q=&kind=&id= */
export interface ShareTargets {
  /** Same-car people first, then chats, then people you follow; or name matches when searching. */
  people: { id: string; name: string; avatarUrl: string | null; sameCar: string | null }[];
  /** Your groups you may post in (active, not muted). */
  groups: { id: string; name: string; photoUrl: string | null; visibility: "public" | "private" }[];
  /** Set when the thing is in a private group: it can only be shared there, so no people. */
  onlyGroup: string | null;
}

// ---------------------------------------------------------------- admin dashboard analysis (ADR 0052)

/** One daily series as the dashboard shows it. The API works these out; apps only draw them. */
export interface AdminSeries {
  /** Every one of the last 30 days, oldest first; days with nothing are 0. */
  days: DayCount[];
  /** The 30 days added up. */
  total: number;
  /** The 30-day total divided by 30, rounded (for series that can't be added up, like active people). */
  dailyAverage: number;
  /** Last 7 days against the 7 before, in percent (rounded); null when there is nothing to compare. */
  weekChange: number | null;
}

/** One row of a ranked list, with its share of the people active this month. */
export interface AdminRankedRow {
  name: string;
  n: number;
  /** Rounded percent of the people active this month. */
  share: number;
  /** Bar length, 0 to 100. */
  bar: number;
}

/** A ranked list cut to the top five; the rest folded into one "Other" row (null if not needed). */
export interface AdminRanked {
  /** Every row, for "Show all". */
  rows: AdminRankedRow[];
  top: AdminRankedRow[];
  other: { count: number; n: number; share: number; bar: number } | null;
}

export interface AdminAnalysis {
  signUps: AdminSeries;
  active: AdminSeries;
  posts: AdminSeries;
  likes: AdminSeries;
  comments: AdminSeries;
  listings: AdminSeries;
  messages: AdminSeries;
  countries: AdminRanked;
  platforms: AdminRanked;
  apps: AdminRanked;
  /** People active today out of people active this month, rounded percent. */
  stickiness: number;
  /** Rounded to one decimal; null when there is nothing to divide by. */
  ratios: { postsPerActive: number | null; likesPerPost: number | null; commentsPerPost: number | null };
  /** The last 48 hours. errorRate is a percent with two decimals, null with no requests. */
  health: { requests: number; errors: number; errorRate: number | null; avgMs: number };
  /** The fullest database: its size, how full it is (percent, one decimal) and whether it is near the 10 GB limit. */
  storage: { biggestBytes: number; usedPercent: number; nearFull: boolean };
}
// ---------------------------------------------------------------- Explore (ADR 0050)

/** A topic chip on Explore. The list and what each topic matches live on the server. */
export interface ExploreTopic {
  /** "all" shows everything; others filter, e.g. "jdm", "drift". */
  id: string;
  label: { en: string; ar: string };
}
/** One square on the Explore grid: the first photo of a popular public post. */
export interface ExploreItem {
  postId: string;
  photoUrl: string;
  /** How many photos the post has; more than 1 shows a small "more photos" icon. */
  photoCount: number;
  likeCount: number;
}
export interface ExplorePage {
  /** Only on the first page (no cursor), so apps need no second call to draw the chips. */
  topics?: ExploreTopic[];
  items: ExploreItem[];
  nextCursor: string | null;
}
export const EXPLORE_MAX_PAGE = 30;
/** GET /posts/explore query. Unknown topics are refused by the server. */
export const exploreQuery = z.object({
  topic: z.optional(z.string().check(z.regex(/^[a-z0-9-]{1,32}$/, "explore.topic"))),
  cursor: z.optional(z.string().check(z.maxLength(200, "explore.cursor"))),
  limit: z.optional(
    z.coerce.number().check(z.minimum(1, "explore.limit"), z.maximum(EXPLORE_MAX_PAGE, "explore.limit")),
  ),
});
export type ExploreQuery = z.infer<typeof exploreQuery>;

// ---------------------------------------------------------------- inbox (ADR 0054)

/** One row of the Inbox: a private chat or a chat about a market listing. */
export type InboxItem =
  | { type: "chat"; at: string; unread: boolean; chat: ChatSummary }
  | { type: "market"; at: string; unread: boolean; conversation: Conversation };

/** GET /api/v1/inbox: both kinds already merged, newest first; requests wait apart. */
export interface Inbox {
  items: InboxItem[];
  /** Rows with something new. */
  unreadCount: number;
  /** Chat requests waiting for an answer: how many, and the newest few (for the faces). */
  requests: { count: number; preview: ChatSummary[] };
}

// ---------------------------------------------------------------- alerts in sections (ADR 0055)

/**
 * The app's time zone (IANA name such as "Asia/Amman"), sent on every request. The server uses it
 * where a day matters, like the Alerts sections. Missing or unknown means UTC.
 */
export const TIME_ZONE_HEADER = "X-Revo-TZ";

/** A real IANA time zone name the runtime knows. */
export function isTimeZone(value: string | null | undefined): value is string {
  if (!value || value.length > 64 || !/^[A-Za-z0-9_+\-/]+$/.test(value)) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/** "new" = not read yet; the others are by the person's own day. */
export type AlertSectionKey = "new" | "today" | "week" | "earlier";

/** One row of the Alerts list: one alert, or many likes on one post / many follows folded together. */
export interface AlertGroup {
  /** Stable for this row. */
  key: string;
  kind: AlertKind;
  /** The newest people first (at most 3). */
  actors: { id: string; name: string; avatarUrl?: string | null }[];
  /** How many people are in the row. */
  count: number;
  postId: string | null;
  group: { id: string; name: string } | null;
  /** The start of the comment, only when the row is one alert. */
  snippet: string | null;
  /** The newest alert in the row. */
  latestAt: string;
  unread: boolean;
  /** Where tapping the row goes. "followers" = the list of my followers (id = my id). */
  target: { type: "post" | "group" | "person" | "followers"; id: string };
}

export interface AlertSection {
  key: AlertSectionKey;
  groups: AlertGroup[];
}

/**
 * GET /api/v1/alerts/sections. A group is never split over two pages. The next page may start with
 * the same section key as the end of this one: the app adds its groups to that section.
 */
export interface AlertSectionPage {
  sections: AlertSection[];
  nextCursor: string | null;
  /** The time zone the days were counted in. */
  timeZone: string;
  /**
   * True when the person has any unread alert, also one no row shows (an alert that came late with
   * an old time can be older than the newest 1,000, ADR 0061). The app marks all read
   * (POST /api/v1/alerts/read) when this is true, so the badge never stays stuck.
   */
  hasUnread: boolean;
  /**
   * True on the last page when the person has older alerts than the list shows (it shows the
   * newest 1,000, ADR 0058). False on other pages.
   */
  moreHistory: boolean;
}

/** A car's name in plain words, always year, make, model ("2022 Toyota GR86"), in every language. */
export function carName(car: { year: number; make: string; model: string }): string {
  return `${car.year} ${car.make.trim()} ${car.model.trim()}`;
}

/**
 * `carName` wrapped in the invisible Unicode isolate marks U+2068 … U+2069, for plain-text places
 * that can't hold a `<bdi>` (a `<select>` option): in Arabic text the year can't jump to the end
 * ("Toyota GR86 2022"). Where markup is possible, draw `carName` inside a `<bdi>` instead, so copying
 * the name gives plain words. For screens only: store and search the plain words (ADR 0071).
 */
export function carLabel(car: { year: number; make: string; model: string }): string {
  return `\u2068${carName(car)}\u2069`;
}

/** One decision of the AI on a report or an appeal, or a super admin's emergency action (ADR 0067). */
export interface AiDecision {
  id: string;
  source: "report" | "appeal" | "admin" | "undo";
  kind: (typeof REPORT_KINDS)[number];
  targetId: string;
  parentId: string | null;
  ownerId: string;
  /** The main reason people gave, or "appeal". */
  reason: string;
  /** What was found (words, harassment, threat, hate, sexual, child, violence, self-harm, spam, scam). */
  category: string | null;
  outcome:
    | "removed"
    | "strike"
    | "warned"
    | "suspended"
    | "banned"
    | "no_action"
    | "accepted"
    | "rejected"
    | "referred"
    | "undone";
  content: "removed" | "kept" | "restored" | null;
  account: "none" | "strike" | "warning" | "suspension" | "ban" | "lifted" | null;
  until: string | null;
  /** The rule from the table in ADR 0067. */
  rule: string;
  why: string;
  flags: string[];
  scores: Record<string, number>;
  reporters: number;
  decidedAt: string;
  /** "ai" or the super admin's account id. */
  by: string;
  undone: boolean;
  /** It did something the super admin can reverse. */
  canUndo: boolean;
  /** The text that was judged, cut to ~120 characters (admins only); null for photos. */
  excerpt?: string | null;
}

/** GET /api/v1/admin/reports: the AI's decisions, newest first (ADR 0067). */
export interface AiDecisionLog {
  decisions: (AiDecision & { ownerName: string })[];
  /** Reported things and appeals the AI hasn't decided yet (the model was down, or they are new). */
  waiting: { reports: number; appeals: number; total: number };
  /** Since the viewer's midnight (X-Revo-TZ): decisions, and how many took something down. */
  today: { decided: number; removed: number };
  /** When the AI last decided anything; null when never. */
  lastAiAt: string | null;
  /** Only the super admin may reverse a decision; the app shows Undo only then. */
  canUndo: boolean;
  /** For the super admin only: appeals a person must answer. Empty for admins. */
  humanAppeals: HumanAppeal[];
}

/** GET /api/v1/people/me/standing: what was decided about my content and account (ADR 0067). */
export interface MyStanding {
  decisions: {
    id: string;
    source: "report" | "appeal" | "admin" | "undo";
    kind: (typeof REPORT_KINDS)[number];
    outcome: AiDecision["outcome"];
    /** The rule from ADR 0067; the app shows its plain sentence. */
    rule: string;
    category: string | null;
    decidedAt: string;
    until: string | null;
    undone: boolean;
    /** The person can ask for a review of this one. */
    canAppeal: boolean;
    /** My own text that was acted on (cut to ~120 characters); null for photos. Never who reported. */
    excerpt: string | null;
  }[];
  /** Strikes in the last 30 days. */
  strikes30: number;
  suspendedUntil: string | null;
  /** What one more strike would do. */
  next: "strike" | "warning" | "suspension" | "ban";
  appealOpen: boolean;
}

/** An appeal a person must answer (the super admin): the AI can't check it, or it is serious. */
export interface HumanAppeal {
  id: string;
  accountId: string;
  name: string;
  text: string;
  createdAt: string;
  rule: string;
}

// ---------------------------------------------------------------- live signals (ADR 0029, 0069)

/**
 * Parts of the app's saved data that one of your own changes touched. Sent to your other open
 * windows and devices after a change, so they refresh just those parts.
 */
export type SyncArea =
  "posts" | "people" | "avatar" | "garage" | "market" | "groups" | "chats" | "alerts" | "foryou" | "session";

/**
 * What the live connection (GET /api/v1/live) tells an open app. Small on purpose: it says what
 * changed, the app then asks for it with its normal requests. Nothing private travels in it.
 */
export type LiveSignal =
  | { type: "alert"; postId?: string }
  | { type: "message"; conversationId: string }
  | { type: "chat"; chatId: string }
  /** You changed something in another window or device. */
  | { type: "sync"; areas: SyncArea[] }
  /** You blocked this person (in another window or device): remove what is shown of theirs. */
  | { type: "blocked"; accountId: string };

/** Sent on writes by the web app; the live connection then skips the window that made the change. */
export const TAB_HEADER = "X-Revo-Tab";

// ---------------------------------------------------------------- public links (ADR 0073)

/**
 * The version of the "let people without Revo open my shared links" text a person agreed to.
 * Saved with their answer and its time (documented consent, Jordan PDPL). Raise it when the text
 * changes meaning, so people are asked again.
 */
export const PUBLIC_LINKS_VERSION = 2;

/** GET and PUT /api/v1/people/me/public-links. Off until the person says yes. */
export interface PublicLinksSetting {
  allowed: boolean;
  /** False until the person answered once (at sign-up, the one-time card or Settings). */
  asked: boolean;
  decidedAt: string | null;
  /** The version of the text they answered (null: never asked). */
  version: number | null;
  /**
   * Show the one-time question now: never asked, and the profile is ready (right after sign-up
   * the sign-up answer may still be on its way, so the app must not ask twice).
   */
  askNow: boolean;
}
export const publicLinksInput = z.object({ allowed: z.boolean() });
export type PublicLinksInput = z.infer<typeof publicLinksInput>;

/** A person as a signed-out visitor sees them: nothing more than this. */
export interface PublicPerson {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
}

export interface PublicCar {
  id: string;
  /** "2022 Toyota GR86". */
  title: string;
  photoUrl: string | null;
}

/** GET /api/v1/public/posts/:id. Counts only: no comments, no likers, nothing about the viewer. */
export interface PublicPost {
  id: string;
  /** "car_added": the automatic "added a car to their garage" post. */
  kind: PostKind;
  author: PublicPerson;
  body: string | null;
  photoUrls: string[];
  car: { title: string; photoUrl: string | null } | null;
  likeCount: number;
  commentCount: number;
  createdAt: string;
}

/** GET /api/v1/public/listings/:id. Active listings only; never the seller's phone. */
export interface PublicListing {
  id: string;
  category: ListingCategory;
  kind: ListingKind;
  title: string;
  price: number;
  currency: Currency;
  rentPeriod: RentPeriod | null;
  city: string;
  description: string | null;
  photoUrls: string[];
  car: PublicCar | null;
  seller: PublicPerson;
  createdAt: string;
}

/** GET /api/v1/public/people/:idOrUsername. Name, cars and posts only (no followers, groups, bio). */
export interface PublicProfile {
  person: PublicPerson;
  cars: PublicCar[];
  posts: PublicPost[];
}

/**
 * Pages a signed-out visitor may open by link, and where the app may send someone back after
 * signing in. Only these exact shapes, so a "next" link can never leave Revo (no open redirect).
 */
export const PUBLIC_PATH = /^\/(posts|market|listings|people)\/([A-Za-z0-9_-]{1,64})$/;

// ---------------------------------------------------------------- phone app sign-in (ADR 0074)

/**
 * Phone apps sign in with `X-Revo-Session: token` plus these two headers (the name URI-encoded,
 * so any language fits in a header). The answer then has `tokens` and sets no cookie.
 */
export const DEVICE_ID_HEADER = "X-Revo-Device-Id";
export const DEVICE_NAME_HEADER = "X-Revo-Device-Name";

/** The device a phone app says it is: a random id it made once and keeps, and a name for people. */
export const appDeviceInput = z.object({
  id: z.string().check(z.regex(/^[A-Za-z0-9_-]{8,100}$/, "device.invalid")),
  name: z.string().check(z.trim(), z.minLength(1, "device.invalid"), z.maxLength(64, "device.invalid")),
});
export type AppDeviceInput = z.infer<typeof appDeviceInput>;

/** Access token: 15 minutes, sent as `Authorization: Bearer`. Refresh token: 60 days, used once. */
export interface AppTokens {
  accessToken: string;
  accessExpiresAt: string;
  refreshToken: string;
  refreshExpiresAt: string;
}

/** POST /api/v1/auth/token/refresh (with the `X-Revo-Device-Id` header). Answer: AppTokens. */
export const refreshTokenInput = z.object({
  refreshToken: z.string().check(z.minLength(20, "token.invalid"), z.maxLength(200, "token.invalid")),
});
export type RefreshTokenInput = z.infer<typeof refreshTokenInput>;

/** GET /api/v1/auth/devices: where I am signed in (browsers and phones). */
export interface SignedInDevice {
  id: string;
  /** The phone's name, or a short description of the browser. */
  name: string;
  /** A phone app (tokens) rather than a browser (cookie). */
  app: boolean;
  /** This request's own sign-in. */
  current: boolean;
  createdAt: string;
  lastSeenAt: string;
}
export interface SignedInDeviceList {
  devices: SignedInDevice[];
}

/**
 * `Idempotency-Key` on POST /posts (ADR 0078): one key per draft, sent again on every retry. A
 * repeat within a day returns the first post instead of making a second one.
 */
export const IDEMPOTENCY_HEADER = "Idempotency-Key";
export const IDEMPOTENCY_HOURS = 24;
export const idempotencyInput = z.object({
  idempotencyKey: z.optional(z.string().check(z.regex(/^[A-Za-z0-9_-]{8,64}$/, "idempotency.invalid"))),
});

// ---------------------------------------------------------------- phone app push (ADR 0080)

/**
 * PUT /api/v1/push/device: the phone app's push token (Firebase Cloud Messaging on Android, APNs
 * later on iPhone), saved for this device (`X-Revo-Device-Id`) and this sign-in. It is deleted on
 * sign-out, when the sign-in is ended from another device, and when the account is erased.
 */
export const pushDeviceInput = z.object({
  platform: z.enum(["android", "ios"], { message: "push.platform" }),
  // FCM tokens are letters, digits, "-", "_" and ":" (about 160 long); APNs tokens are 64 hex digits.
  token: z.string().check(z.regex(/^[A-Za-z0-9_:-]{20,512}$/, "push.token")),
});
export type PushDeviceInput = z.infer<typeof pushDeviceInput>;
/** GET /api/v1/push/device: whether this phone gets pushes for this account. */
export interface PushDeviceState {
  on: boolean;
}
