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
  { accountId: string; username: string; displayName: string }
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
  { followerId: string; followeeId: string; following: boolean }
>;

export type RevoEvent = UserRegistered | CarAdded | PostCreated | PersonFollowed;
