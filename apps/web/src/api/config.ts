import type { PublicConfig } from "@revo/contracts/site";
import { SITE } from "@revo/contracts/site";
import { useQuery } from "@tanstack/react-query";
import { api } from "./client";

/**
 * Revo's site settings from the server (GET /config, ADR 0084): company name, contact email and
 * the public address. Nothing of these is written into the website; until the answer comes, the
 * values of config/site.json stand in, and shared links use this page's own address.
 */
export function useSiteConfig(): PublicConfig {
  const { data } = useQuery({
    queryKey: ["config"],
    queryFn: () => api<PublicConfig>("GET", "/config"),
    staleTime: 60 * 60_000,
    gcTime: Infinity,
  });
  return data ?? { ...SITE.production, publicOrigin: location.origin, apiOrigin: location.origin };
}

/** The address shared links, copied links and QR codes start with. */
export const usePublicOrigin = () => useSiteConfig().publicOrigin;
