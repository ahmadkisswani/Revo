import type { Profile, UpdateProfileInput } from "@revo/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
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
