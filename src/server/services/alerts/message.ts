import type { CheckErrorCode } from "@/shared/schemas/monitors";

/** Dados mínimos para montar uma mensagem de alerta (sem URL completa nem dono). */
export interface DiscordAlertMessageInput {
  kind: "opened" | "resolved";
  monitorName: string;
  monitorUrl: string;
  startedAt: number;
  openedAt: number;
  resolvedAt: number | null;
  causeCode: CheckErrorCode | null;
  causeHttpStatus: number | null;
}

function hostOf(rawUrl: string): string {
  try {
    return new URL(rawUrl).host;
  } catch {
    return rawUrl;
  }
}

function formatUtc(timestamp: number): string {
  return `${new Date(timestamp).toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

function describeCause(code: CheckErrorCode | null, httpStatus: number | null): string {
  if (code === "http_status") {
    return httpStatus === null ? "resposta HTTP fora de 2xx" : `resposta HTTP ${httpStatus}`;
  }
  switch (code) {
    case "timeout":
      return "tempo limite esgotado";
    case "network":
      return "erro de rede";
    case "tls":
      return "erro de TLS";
    case "too_many_redirects":
      return "redirecionamentos demais";
    case "blocked_url":
      return "URL bloqueada";
    case "invalid_redirect":
      return "redirecionamento inválido";
    case "unknown":
      return "erro desconhecido";
    case null:
      return "causa não registrada";
  }
}

/** Texto do alerta em pt-BR, sem menções e com apenas o hostname do monitor. */
export function buildDiscordAlertContent(input: DiscordAlertMessageInput): string {
  const name = input.monitorName.replace(/\s+/gu, " ").trim() || "Monitor";
  const host = hostOf(input.monitorUrl);

  if (input.kind === "opened") {
    return [
      `Queda detectada: ${name} (${host}) está fora do ar.`,
      `Causa: ${describeCause(input.causeCode, input.causeHttpStatus)}.`,
      `Primeira falha: ${formatUtc(input.startedAt)}. Incidente aberto: ${formatUtc(input.openedAt)}.`,
    ].join("\n");
  }

  const resolvedAt = input.resolvedAt ?? input.openedAt;
  return [
    `Recuperação: ${name} (${host}) voltou ao ar.`,
    `Incidente encerrado em ${formatUtc(resolvedAt)}.`,
    `Primeira falha: ${formatUtc(input.startedAt)}.`,
  ].join("\n");
}

export interface DiscordWebhookPayload {
  content: string;
  allowed_mentions: { parse: [] };
}

/** Corpo enviado ao webhook: somente texto e menções desabilitadas. */
export function buildDiscordPayload(input: DiscordAlertMessageInput): DiscordWebhookPayload {
  return {
    content: buildDiscordAlertContent(input),
    allowed_mentions: { parse: [] },
  };
}
