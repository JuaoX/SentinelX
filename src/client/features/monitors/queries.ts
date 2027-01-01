import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";

import { apiRequest } from "@/client/lib/api";
import { FIRST_CHECK_REFRESH_INTERVAL_MS, LIVE_REFRESH_INTERVAL_MS } from "@/shared/constants";
import type { MonitorCreateInput, MonitorUpdateInput } from "@/shared/schemas/monitors";
import {
  monitorDetailResponseSchema,
  monitorIncidentsResponseSchema,
  monitorListResponseSchema,
  monitorMutationResponseSchema,
} from "@/shared/schemas/monitors";
import type {
  MonitorDetailDto,
  MonitorDetailResponse,
  MonitorMutationResponse,
  MonitorRange,
} from "@/shared/types";

/** Prefixo de todas as queries de monitores (lista, detalhe e incidentes). */
export const monitorsQueryKey = ["monitors"] as const;

export function monitorQueryKey(id: string, range: MonitorRange = "24h") {
  return ["monitors", id, { range }] as const;
}

export function monitorIncidentsQueryKey(id: string) {
  return ["monitors", id, "incidents"] as const;
}

function refreshIntervalFor(
  monitors: ReadonlyArray<{ isPaused: boolean; lastCheckedAt: number | null }>,
): number {
  return monitors.some((monitor) => !monitor.isPaused && monitor.lastCheckedAt === null)
    ? FIRST_CHECK_REFRESH_INTERVAL_MS
    : LIVE_REFRESH_INTERVAL_MS;
}

export function useMonitors() {
  return useQuery({
    queryKey: monitorsQueryKey,
    queryFn: ({ signal }) =>
      apiRequest("/api/monitors", { schema: monitorListResponseSchema, signal }),
    refetchInterval: (query) =>
      query.state.data ? refreshIntervalFor(query.state.data.monitors) : LIVE_REFRESH_INTERVAL_MS,
  });
}

export function useMonitor(id: string, range: MonitorRange = "24h") {
  return useQuery({
    queryKey: monitorQueryKey(id, range),
    queryFn: ({ signal }) =>
      apiRequest(`/api/monitors/${encodeURIComponent(id)}?range=${range}`, {
        schema: monitorDetailResponseSchema,
        signal,
      }),
    enabled: id.length > 0,
    // Mantém a tela montada ao trocar o período; o gráfico mostra carregamento até a série nova chegar.
    placeholderData: keepPreviousData,
    refetchInterval: (query) =>
      query.state.data ? refreshIntervalFor([query.state.data.monitor]) : LIVE_REFRESH_INTERVAL_MS,
  });
}

export function useMonitorIncidents(id: string) {
  return useQuery({
    queryKey: monitorIncidentsQueryKey(id),
    queryFn: ({ signal }) =>
      apiRequest(`/api/monitors/${encodeURIComponent(id)}/incidents`, {
        schema: monitorIncidentsResponseSchema,
        signal,
      }),
    enabled: id.length > 0,
    refetchInterval: LIVE_REFRESH_INTERVAL_MS,
  });
}

function useInvalidateAllMonitors() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: monitorsQueryKey });
}

/** Atualiza imediatamente o detalhe em cache (qualquer período); a invalidação reconcilia depois. */
function setMonitorDetailInCache(queryClient: QueryClient, monitor: MonitorDetailDto) {
  queryClient.setQueriesData<MonitorDetailResponse>(
    { queryKey: ["monitors", monitor.id] },
    (current) => {
      if (!current || !("series" in current)) {
        return current;
      }
      return { ...current, monitor };
    },
  );
}

export function useCreateMonitor() {
  const invalidate = useInvalidateAllMonitors();
  return useMutation({
    mutationFn: (input: MonitorCreateInput) =>
      apiRequest<MonitorMutationResponse>("/api/monitors", {
        method: "POST",
        body: input,
        schema: monitorMutationResponseSchema,
      }),
    onSuccess: () => invalidate(),
  });
}

export function useUpdateMonitor(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: MonitorUpdateInput) =>
      apiRequest<MonitorMutationResponse>(`/api/monitors/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: input,
        schema: monitorMutationResponseSchema,
      }),
    onSuccess: (data) => {
      setMonitorDetailInCache(queryClient, data.monitor);
      return queryClient.invalidateQueries({ queryKey: monitorsQueryKey });
    },
  });
}

export function useDeleteMonitor() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      apiRequest<void>(`/api/monitors/${encodeURIComponent(id)}`, { method: "DELETE" }),
    onSuccess: (_data, id) => {
      queryClient.removeQueries({ queryKey: ["monitors", id] });
      return queryClient.invalidateQueries({ queryKey: monitorsQueryKey });
    },
  });
}

export function usePauseMonitor() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      apiRequest<MonitorMutationResponse>(`/api/monitors/${encodeURIComponent(id)}/pause`, {
        method: "POST",
        schema: monitorMutationResponseSchema,
      }),
    onSuccess: (data) => {
      setMonitorDetailInCache(queryClient, data.monitor);
      return queryClient.invalidateQueries({ queryKey: monitorsQueryKey });
    },
  });
}

export function useResumeMonitor() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      apiRequest<MonitorMutationResponse>(`/api/monitors/${encodeURIComponent(id)}/resume`, {
        method: "POST",
        schema: monitorMutationResponseSchema,
      }),
    onSuccess: (data) => {
      setMonitorDetailInCache(queryClient, data.monitor);
      return queryClient.invalidateQueries({ queryKey: monitorsQueryKey });
    },
  });
}

export type { MonitorDetailResponse };
