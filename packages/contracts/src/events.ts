/**
 * Events modules use to tell each other what happened.
 * Every event has a unique id so consumers can ignore a redelivery.
 */
export interface EventEnvelope<TType extends string, TData> {
  id: string;
  type: TType;
  version: 1;
  occurredAt: string;
  data: TData;
}

export type UserRegistered = EventEnvelope<
  "user.registered",
  {
    accountId: string;
    username: string;
    displayName: string;
    /** The public links choice made at sign-up (ADR 0073); missing: not asked. */
    publicLinks?: boolean;
  }
>;

export type CarAdded = EventEnvelope<
  "car.added",
  {
    carId: string;
    ownerId: string;
    make: string;
    model: string;
    year: number;
    /** The owner's name when the car was added. Missing on events sent before sprint 4. */
    ownerName?: string;
  }
>;

export type PostCreated = EventEnvelope<
  "post.created",
  { postId: string; authorId: string; kind: "post" | "car_added"; carId: string | null; photoCount: number }
>;

/** Someone followed (following: true) or unfollowed (false) someone. */
export type PersonFollowed = EventEnvelope<
  "person.followed",
  { followerId: string; followeeId: string; following: boolean; followerName?: string }
>;

/** Someone liked a post (not their own). */
export type PostLiked = EventEnvelope<
  "post.liked",
  { postId: string; postAuthorId: string; likerId: string; likerName: string }
>;

/** Someone commented on a post (not their own). */
export type CommentAdded = EventEnvelope<
  "comment.added",
  {
    postId: string;
    postAuthorId: string;
    commentId: string;
    commenterId: string;
    commenterName: string;
    snippet: string;
    /** Set on replies: who wrote the comment being answered. */
    parentAuthorId?: string;
    /** People @mentioned. */
    mentionIds?: string[];
  }
>;

/** What search can find (ADR 0017). */
export type SearchKind = "post" | "person" | "listing";

/**
 * A post, profile or listing changed (edited, deleted, closed). The search index reads its
 * current state when the event is handled, so events arriving out of order still end right.
 */
export type SearchChanged = EventEnvelope<"search.changed", { kind: SearchKind; id: string }>;

/** Someone blocked (blocking: true) or unblocked (false) someone (ADR 0018). */
export type PersonBlocked = EventEnvelope<
  "person.blocked",
  { blockerId: string; blockedId: string; blocking: boolean }
>;

export type RevoEvent =
  | UserRegistered
  | CarAdded
  | PostCreated
  | PersonFollowed
  | PostLiked
  | CommentAdded
  | SearchChanged
  | PersonBlocked;
