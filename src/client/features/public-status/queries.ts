import { keepPreviousData, useQuery } from "@tanstack/react-query";

import { apiRequest } from "@/client/lib/api";
import { FIRST_CHECK_REFRESH_INTERVAL_MS, LIVE_REFRESH_INTERVAL_MS } from "@/shared/constants";
import { publicStatusResponseSchema } from "@/shared/schemas/monitors";
import type { MonitorRange } from "@/shared/types";

export function publicStatusQueryKey(slug: string, range: MonitorRange) {
  return ["public-status", slug, { range }] as const;
}

/**
 * Consulta a API pública de status com atualização automática a cada 60 s.
 * Mantém os dados anteriores ao trocar o período para a página não sumir;
 * o gráfico mostra carregamento até a série do novo período chegar.
 */
export function usePublicStatus(slug: string, range: MonitorRange) {
  return useQuery({
    queryKey: publicStatusQueryKey(slug, range),
    queryFn: ({ signal }) =>
      apiRequest(`/api/public/status/${encodeURIComponent(slug)}?range=${range}`, {
        schema: publicStatusResponseSchema,
        signal,
      }),
    enabled: slug.length > 0,
    placeholderData: keepPreviousData,
    refetchInterval: (query) => {
      const monitor = query.state.data?.monitor;
      return monitor && !monitor.isPaused && monitor.lastCheckedAt === null
        ? FIRST_CHECK_REFRESH_INTERVAL_MS
        : LIVE_REFRESH_INTERVAL_MS;
    },
  });
}
