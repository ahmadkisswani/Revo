import type {
  Conversation,
  Listing,
  ListingCategory,
  ListingInput,
  ListingKind,
  ListingPage,
  Message,
  UpdateListingInput,
} from "@revo/contracts";
import { CLIENT_HEADER, CLIENT_HEADER_VALUE, type ApiProblem } from "@revo/contracts";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiRequestError, api } from "./client";
import { useSafetyNet } from "./live";

/**
 * The server keeps market pages for 30 seconds. After this person changes a listing, their next
 * minute of pages skips those copies, so they see their change at once.
 */
let marketChangedAt = 0;
const marketChanged = () => {
  marketChangedAt = Date.now();
};

export interface MarketFilter {
  category?: ListingCategory;
  kind?: ListingKind;
  q?: string;
}

const listingKey = (id: string) => ["market", "listing", id] as const;
const UNREAD_KEY = ["market", "unread"] as const;

export function useListings(filter: MarketFilter) {
  return useInfiniteQuery({
    queryKey: ["market", "browse", filter],
    initialPageParam: "",
    queryFn: ({ pageParam }) => {
      const params = new URLSearchParams();
      if (filter.category) params.set("category", filter.category);
      if (filter.kind) params.set("kind", filter.kind);
      if (filter.q?.trim()) params.set("q", filter.q.trim());
      if (pageParam) params.set("cursor", pageParam);
      if (Date.now() - marketChangedAt < 60_000) params.set("v", String(marketChangedAt));
      return api<ListingPage>("GET", `/market/listings?${params}`);
    },
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  });
}

export function useListing(id: string) {
  return useQuery({ queryKey: listingKey(id), queryFn: () => api<Listing>("GET", `/market/listings/${id}`) });
}

/** What a person has on the market now (their profile page). */
export function usePersonListings(accountId: string) {
  return useQuery({
    queryKey: ["market", "person", accountId],
    queryFn: () => api<Listing[]>("GET", `/market/people/${accountId}/listings`),
  });
}

export function useMyListings() {
  return useQuery({
    queryKey: ["market", "mine"],
    queryFn: () => api<Listing[]>("GET", "/market/listings/mine"),
  });
}

export function useCreateListing() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: ListingInput) => api<Listing>("POST", "/market/listings", input),
    onSuccess: () => {
      marketChanged();
      return queryClient.invalidateQueries({ queryKey: ["market"] });
    },
  });
}

export function useUpdateListing(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateListingInput) => api<Listing>("PATCH", `/market/listings/${id}`, input),
    onSuccess: (listing) => {
      marketChanged();
      queryClient.setQueryData(listingKey(id), listing);
      return queryClient.invalidateQueries({ queryKey: ["market", "browse"] });
    },
  });
}

export function useCloseListing(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api<void>("POST", `/market/listings/${id}/close`),
    onSuccess: () => {
      marketChanged();
      return queryClient.invalidateQueries({ queryKey: ["market"] });
    },
  });
}

/** Photos go up one at a time after the listing exists, already resized and without location data. */
export async function uploadListingPhoto(listingId: string, photo: Blob): Promise<Listing> {
  let response: Response;
  try {
    response = await fetch(`/api/v1/market/listings/${listingId}/photos`, {
      method: "POST",
      credentials: "same-origin",
      headers: { [CLIENT_HEADER]: CLIENT_HEADER_VALUE, "Content-Type": photo.type || "image/jpeg" },
      body: photo,
    });
  } catch {
    throw new ApiRequestError({ type: "about:blank", title: "No connection", status: 0, code: "internal" });
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new ApiRequestError(data as ApiProblem);
  marketChanged();
  return data as Listing;
}

export function removeListingPhoto(listingId: string, photoUrl: string) {
  const photoId = photoUrl.split("/").pop();
  marketChanged();
  return api<Listing>("DELETE", `/market/listings/${listingId}/photos/${photoId}`);
}

export function useMessageSeller(listingId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: string) =>
      api<Conversation>("POST", `/market/listings/${listingId}/messages`, { body }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["market", "conversations"] }),
  });
}

export function useConversations() {
  const every = useSafetyNet(60_000);
  return useQuery({
    queryKey: ["market", "conversations"],
    queryFn: () => api<Conversation[]>("GET", "/market/conversations"),
    refetchInterval: every,
  });
}

/** Drives the dot on the Inbox tab. */
export function useUnreadCount() {
  const every = useSafetyNet(60_000);
  return useQuery({
    queryKey: UNREAD_KEY,
    queryFn: () => api<{ count: number }>("GET", "/market/conversations/unread"),
    refetchInterval: every,
    select: (data) => data.count,
  });
}

export function useThread(conversationId: string) {
  const queryClient = useQueryClient();
  const every = useSafetyNet(20_000);
  return useQuery({
    queryKey: ["market", "thread", conversationId],
    queryFn: async () => {
      const thread = await api<{ conversation: Conversation; messages: Message[] }>(
        "GET",
        `/market/conversations/${conversationId}/messages`,
      );
      queryClient.invalidateQueries({ queryKey: UNREAD_KEY });
      return thread;
    },
    // Live updates bring new messages at once; this is only the safety net.
    refetchInterval: every,
  });
}

export function useReply(conversationId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: string) =>
      api<Message>("POST", `/market/conversations/${conversationId}/messages`, { body }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["market", "thread", conversationId] });
      queryClient.invalidateQueries({ queryKey: ["market", "conversations"] });
    },
  });
}

const SAVED_LISTINGS = ["market", "saved"] as const;

/** My saved listings (newest saved first); also tells every card whether it's saved. */
export function useSavedListings() {
  return useQuery({
    queryKey: SAVED_LISTINGS,
    queryFn: () => api<{ listings: Listing[] }>("GET", "/market/saved").then((r) => r.listings),
    staleTime: 60_000,
  });
}

export function useToggleSaveListing() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ listing, saved }: { listing: Listing; saved: boolean }) =>
      api<{ savedByMe: boolean }>(saved ? "DELETE" : "PUT", `/market/listings/${listing.id}/save`),
    onMutate: ({ listing, saved }) =>
      queryClient.setQueryData<Listing[]>(SAVED_LISTINGS, (list) =>
        saved ? list?.filter((l) => l.id !== listing.id) : [listing, ...(list ?? [])],
      ),
    onSettled: () => queryClient.invalidateQueries({ queryKey: SAVED_LISTINGS }),
  });
}
