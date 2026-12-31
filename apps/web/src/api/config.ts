import type { PublicConfig } from "@revo/contracts/site";
import { useQuery } from "@tanstack/react-query";
import { api } from "./client";

/**
 * Revo's site settings from the server (GET /config, ADR 0084): company name, contact email and
 * the public address of THIS environment. Nothing of these is written into the website.
 * Undefined until the answer comes: pages show a neutral "…" meanwhile.
 */
export function useSiteConfig(): PublicConfig | undefined {
  const { data } = useQuery({
    queryKey: ["config"],
    queryFn: () => api<PublicConfig>("GET", "/config"),
    staleTime: 60 * 60_000,
    gcTime: Infinity,
  });
  return data;
}

/** The address shared links, copied links and QR codes start with: this page's own until /config answers. */
export const usePublicOrigin = () => useSiteConfig()?.publicOrigin ?? location.origin;
