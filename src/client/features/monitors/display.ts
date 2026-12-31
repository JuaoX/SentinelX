import type { DisplayStatus } from "@/client/components/status-badge";
import type { CheckErrorCode, MonitorStatus } from "@/shared/schemas/monitors";

/** Status exibido: pausado sempre vence, mesmo que a última verificação tenha sido up/down. */
export function displayStatus(monitor: {
  isPaused: boolean;
  lastStatus: MonitorStatus;
}): DisplayStatus {
  if (monitor.isPaused) {
    return "paused";
  }
  if (monitor.lastStatus === "up" || monitor.lastStatus === "down") {
    return monitor.lastStatus;
  }
  return "unknown";
}

export const CHECK_ERROR_LABELS: Record<CheckErrorCode, string> = {
  timeout: "Tempo limite esgotado",
  network: "Erro de rede",
  tls: "Erro de TLS",
  http_status: "Resposta HTTP fora de 2xx",
  too_many_redirects: "Redirecionamentos demais",
  blocked_url: "URL bloqueada",
  invalid_redirect: "Redirecionamento inválido",
  unknown: "Erro desconhecido",
};

export function describeCheckError(code: CheckErrorCode | null): string | null {
  return code === null ? null : CHECK_ERROR_LABELS[code];
}

export interface IncidentCause {
  causeCode: CheckErrorCode | null;
  causeHttpStatus: number | null;
}

/** Texto amigável da causa do incidente (código HTTP ou tipo de falha). */
export function describeIncidentCause(incident: IncidentCause): string {
  if (incident.causeCode === "http_status") {
    return incident.causeHttpStatus === null
      ? "Resposta HTTP fora de 2xx"
      : `Resposta HTTP ${incident.causeHttpStatus}`;
  }
  if (incident.causeCode === null) {
    return "Causa não registrada";
  }
  return CHECK_ERROR_LABELS[incident.causeCode];
}

/** Monta o caminho público do monitor (slug aleatório imutável). */
export function publicStatusPath(slug: string): string {
  return `/status/${slug}`;
}
