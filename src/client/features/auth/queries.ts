import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { apiRequest } from "@/client/lib/api";
import { meResponseSchema, type MeResponse } from "@/shared/schemas/auth";

export const meQueryKey = ["auth", "me"] as const;

export function meQueryOptions() {
  return queryOptions({
    queryKey: meQueryKey,
    queryFn: ({ signal }) => apiRequest("/api/auth/me", { schema: meResponseSchema, signal }),
    staleTime: 30_000,
    // A checagem de sessão não deve insistir: 401/erro de rede viram estado de UI.
    retry: false,
  });
}

export function useMe() {
  return useQuery(meQueryOptions());
}

/**
 * Encerra a sessão no servidor e limpa o cache privado do cliente.
 * A navegação para a landing fica a cargo do componente que usa o hook.
 */
export function useLogout() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => apiRequest("/api/auth/logout", { method: "POST" }),
    onSuccess: () => {
      queryClient.setQueryData<MeResponse>(meQueryKey, { user: null });
      queryClient.removeQueries({ queryKey: ["monitors"] });
    },
  });
}
