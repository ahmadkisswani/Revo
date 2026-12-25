import type { PublicLinksSetting, PublicListing, PublicPost, PublicProfile } from "@revo/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiRequestError, api } from "./client";

/** "Not available" is an answer, not a failure to retry. */
const noRetryOn404 = (count: number, error: Error) =>
  !(error instanceof ApiRequestError && error.status === 404) && count < 2;

/** Shared pages for people who are not signed in (ADR 0073). */
export function usePublicPost(id: string) {
  return useQuery({
    queryKey: ["public", "post", id],
    queryFn: () => api<PublicPost>("GET", `/public/posts/${encodeURIComponent(id)}`),
    retry: noRetryOn404,
  });
}

export function usePublicListing(id: string) {
  return useQuery({
    queryKey: ["public", "listing", id],
    queryFn: () => api<PublicListing>("GET", `/public/listings/${encodeURIComponent(id)}`),
    retry: noRetryOn404,
  });
}

export function usePublicProfile(ref: string) {
  return useQuery({
    queryKey: ["public", "person", ref],
    queryFn: () => api<PublicProfile>("GET", `/public/people/${encodeURIComponent(ref)}`),
    retry: noRetryOn404,
  });
}

const LINKS_KEY = ["people", "me", "public-links"] as const;

/** My public links answer (off until I say yes). */
export function usePublicLinks() {
  return useQuery({
    queryKey: LINKS_KEY,
    queryFn: () => api<PublicLinksSetting>("GET", "/people/me/public-links"),
  });
}

export function useSetPublicLinks() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (allowed: boolean) => api<PublicLinksSetting>("PUT", "/people/me/public-links", { allowed }),
    onSuccess: (setting) => queryClient.setQueryData(LINKS_KEY, setting),
  });
}
