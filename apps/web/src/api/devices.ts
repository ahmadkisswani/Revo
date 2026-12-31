import type { SignedInDeviceList } from "@revo/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./client";

const DEVICES_KEY = ["auth", "devices"] as const;

/** Where I am signed in: browsers and phones (GET /auth/devices). */
export function useDevices() {
  return useQuery({
    queryKey: DEVICES_KEY,
    queryFn: () => api<SignedInDeviceList>("GET", "/auth/devices"),
  });
}

/**
 * Signs out the given sign-ins one at a time (DELETE /auth/devices/:id); one failure doesn't
 * stop the rest. Answers how many failed, then reloads the list.
 */
export function useSignOutDevices() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (ids: string[]) => {
      let failed = 0;
      for (const id of ids) {
        try {
          await api<void>("DELETE", `/auth/devices/${encodeURIComponent(id)}`);
        } catch {
          failed++;
        }
      }
      return failed;
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: DEVICES_KEY }),
  });
}
