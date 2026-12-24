import type {
  FollowState,
  PeoplePage,
  PersonSummary,
  Profile,
  UpdateProfileInput,
  DetailsResponse,
  UpdateDetailsInput,
} from "@revo/contracts";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CLIENT_HEADER, CLIENT_HEADER_VALUE, type ApiProblem, type Note } from "@revo/contracts";
import { bumpAvatar } from "../components/Avatar";
import { ApiRequestError, api } from "./client";
import { SESSION_KEY } from "./session";

export const MY_PROFILE_KEY = ["people", "me"] as const;

/** The profile is created by an event right after sign-up, so a 404 briefly means "being set up". */
export function useMyProfile() {
  return useQuery({
    queryKey: MY_PROFILE_KEY,
    queryFn: () => api<Profile>("GET", "/people/me"),
    retry: (count, error) => error instanceof ApiRequestError && error.status === 404 && count < 5,
    retryDelay: (attempt) => Math.min(500 * 2 ** attempt, 4000),
  });
}

export function useUpdateProfile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateProfileInput) => api<Profile>("PATCH", "/people/me", input),
    onSuccess: (profile) => {
      queryClient.setQueryData(MY_PROFILE_KEY, profile);
      queryClient.invalidateQueries({ queryKey: SESSION_KEY });
    },
  });
}

const profileKey = (id: string) => ["people", "profile", id] as const;

/** Someone's public profile, with "do I follow them". */
export function useProfile(id: string) {
  return useQuery({ queryKey: profileKey(id), queryFn: () => api<Profile>("GET", `/people/id/${id}`) });
}

/** Follow or unfollow, shown at once and put right if the server disagrees. */
export function useToggleFollow(id: string) {
  const queryClient = useQueryClient();
  const set = (change: (profile: Profile) => Profile) =>
    queryClient.setQueryData<Profile>(profileKey(id), (profile) => (profile ? change(profile) : profile));
  return useMutation({
    mutationFn: (following: boolean) =>
      api<FollowState>(following ? "PUT" : "DELETE", `/people/id/${id}/follow`),
    onMutate: (following) =>
      set((profile) => ({
        ...profile,
        followedByMe: following,
        followersCount: Math.max(0, profile.followersCount + (following ? 1 : -1)),
      })),
    onSuccess: (state) => {
      set((profile) => ({ ...profile, ...state }));
      // The Following feed changes once the follow reaches the posts module.
      setTimeout(() => queryClient.invalidateQueries({ queryKey: ["posts", "feed"] }), 1500);
    },
    onError: () => queryClient.invalidateQueries({ queryKey: profileKey(id) }),
  });
}

export function useFollows(id: string, direction: "followers" | "following") {
  return useInfiniteQuery({
    queryKey: ["people", direction, id],
    initialPageParam: "",
    queryFn: ({ pageParam }) =>
      api<PeoplePage>(
        "GET",
        `/people/id/${id}/${direction}${pageParam ? `?cursor=${encodeURIComponent(pageParam)}` : ""}`,
      ),
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  });
}

/** Suggestions for an @mention while typing. */
export function usePeopleSearch(query: string) {
  return useQuery({
    queryKey: ["people", "search", query],
    queryFn: () => api<PersonSummary[]>("GET", `/people/search?q=${encodeURIComponent(query)}`),
    enabled: query.length >= 1,
    staleTime: 30_000,
  });
}

/** Upload or remove my profile picture. */
export function useSetAvatar(myId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (photo: Blob | null) => {
      if (!photo) return api<Profile>("DELETE", "/people/me/avatar");
      let response: Response;
      try {
        response = await fetch("/api/v1/people/me/avatar", {
          method: "PUT",
          credentials: "same-origin",
          headers: { [CLIENT_HEADER]: CLIENT_HEADER_VALUE, "Content-Type": photo.type || "image/jpeg" },
          body: photo,
        });
      } catch {
        throw new ApiRequestError({
          type: "about:blank",
          title: "No connection",
          status: 0,
          code: "internal",
        });
      }
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new ApiRequestError(data as ApiProblem);
      return data as Profile;
    },
    onSuccess: (profile) => {
      queryClient.setQueryData(MY_PROFILE_KEY, profile);
      if (myId) bumpAvatar(myId);
    },
  });
}

/** Block or unblock someone (ADR 0018). Feeds change once the block reaches the posts module. */
export function useToggleBlock(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (blocking: boolean) =>
      api<{ blockedByMe: boolean }>(blocking ? "PUT" : "DELETE", `/people/id/${id}/block`),
    onSuccess: ({ blockedByMe }) => {
      queryClient.setQueryData<Profile>(profileKey(id), (profile) =>
        profile
          ? { ...profile, blockedByMe, followedByMe: blockedByMe ? false : profile.followedByMe }
          : profile,
      );
      void queryClient.invalidateQueries({ queryKey: BLOCKED_KEY });
      setTimeout(() => queryClient.invalidateQueries({ queryKey: ["posts"] }), 1500);
    },
  });
}

const BLOCKED_KEY = ["people", "blocked"] as const;

/** The people I blocked (Settings › Blocked). */
export function useBlocked() {
  return useQuery({
    queryKey: BLOCKED_KEY,
    queryFn: () => api<{ people: PersonSummary[] }>("GET", "/people/me/blocked").then((r) => r.people),
  });
}

const DETAILS_KEY = ["people", "details"] as const;

/** "About you" (ADR 0039): private details plus what Revo suggests from the connection. */
export function useDetails() {
  return useQuery({
    queryKey: DETAILS_KEY,
    queryFn: () => api<DetailsResponse>("GET", "/people/me/details"),
  });
}

export function useSaveDetails() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateDetailsInput) => api<DetailsResponse>("PUT", "/people/me/details", input),
    onSuccess: (data) => queryClient.setQueryData(DETAILS_KEY, data),
  });
}

/** "Use your Google photo" (ADR 0039): is there one to offer, and apply it when asked. */
export function useGooglePhoto(enabled: boolean) {
  return useQuery({
    queryKey: ["people", "google-photo"],
    queryFn: () => api<{ available: boolean }>("GET", "/people/me/google-photo"),
    enabled,
    staleTime: 10 * 60_000,
  });
}

export function useUseGooglePhoto(myId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api<Profile>("POST", "/people/me/avatar/google"),
    onSuccess: (profile) => {
      queryClient.setQueryData(MY_PROFILE_KEY, profile);
      if (myId) bumpAvatar(myId);
    },
  });
}

const NOTES_KEY = ["people", "notes"] as const;

/** Car notes I can see (ADR 0049): mine first. Kept fresh every few minutes. */
export function useNotes() {
  return useQuery({
    queryKey: NOTES_KEY,
    queryFn: () => api<{ notes: Note[] }>("GET", "/people/notes").then((r) => r.notes),
    staleTime: 60_000,
    refetchInterval: 5 * 60_000,
  });
}

/** Share a note for 24 hours (text) or take it down (null). */
export function useSetNote() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (text: string | null): Promise<Note | null> => {
      if (text !== null) return api<Note>("PUT", "/people/me/note", { text });
      await api<void>("DELETE", "/people/me/note");
      return null;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: NOTES_KEY }),
  });
}
