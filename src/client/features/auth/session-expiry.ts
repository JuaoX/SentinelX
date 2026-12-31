import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

import { meQueryKey } from "@/client/features/auth/queries";
import { ApiRequestError } from "@/client/lib/api";

/**
 * Quando uma query privada responde 401 (sessão caiu entre a checagem inicial e a
 * chamada), revalida `/api/auth/me` para o ProtectedRoute redirecionar à landing.
 */
export function useHandleSessionExpiry(error: unknown): boolean {
  const queryClient = useQueryClient();
  const isUnauthorized = error instanceof ApiRequestError && error.status === 401;

  useEffect(() => {
    if (isUnauthorized) {
      void queryClient.invalidateQueries({ queryKey: meQueryKey });
    }
  }, [isUnauthorized, queryClient]);

  return isUnauthorized;
}

/** Para mutações: quando a escrita responde 401, dispara a revalidação de `/me`. */
export function useSessionExpiryNotifier(): () => void {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: meQueryKey });
  };
}
