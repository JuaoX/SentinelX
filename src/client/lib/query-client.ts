import { QueryClient } from "@tanstack/react-query";

import { ApiRequestError } from "./api";

/**
 * Cliente do TanStack Query com padrões do app: erros 4xx não são repetidos
 * (401/403/404 não vão melhorar com retry) e falhas de rede ganham uma nova chance.
 */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        refetchOnWindowFocus: false,
        retry: (failureCount, error) => {
          if (error instanceof ApiRequestError) {
            if (error.status >= 400 && error.status < 500) {
              return false;
            }
            if (error.code === "invalid_response") {
              return false;
            }
          }
          return failureCount < 1;
        },
      },
      mutations: {
        retry: false,
      },
    },
  });
}
