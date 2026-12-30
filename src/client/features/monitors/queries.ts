import { useQuery } from "@tanstack/react-query";

import { apiRequest } from "@/client/lib/api";
import { monitorListResponseSchema } from "@/shared/schemas/monitors";

export const monitorsQueryKey = ["monitors"] as const;

export function useMonitors() {
  return useQuery({
    queryKey: monitorsQueryKey,
    queryFn: ({ signal }) =>
      apiRequest("/api/monitors", { schema: monitorListResponseSchema, signal }),
  });
}
