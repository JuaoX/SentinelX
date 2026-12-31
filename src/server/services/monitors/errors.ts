import { ApiError } from "../../lib/errors";

export const MONITOR_NOT_FOUND_MESSAGE = "Monitor não encontrado.";

export const MONITOR_USER_LIMIT_MESSAGE =
  "Você já usa os 5 monitores do plano gratuito. Exclua um monitor para criar outro.";
export const MONITOR_GLOBAL_LIMIT_MESSAGE =
  "O limite de 30 monitores ativos foi atingido. Tente novamente mais tarde.";
export const MONITOR_GLOBAL_ACTIVE_LIMIT_MESSAGE =
  "O limite de 30 monitores ativos foi atingido. Pause outro monitor antes de retomar este.";

export function monitorNotFoundError(): ApiError {
  return new ApiError(404, "not_found", MONITOR_NOT_FOUND_MESSAGE);
}

/**
 * Traduz os erros dos triggers de limite do D1 para os códigos públicos da API.
 * A ordem importa: `global_*` contém o sufixo `monitor_limit_reached`.
 */
export function mapMonitorTriggerError(error: unknown): ApiError | null {
  const message = error instanceof Error ? error.message : String(error);

  if (message.includes("global_active_monitor_limit_reached")) {
    return new ApiError(
      409,
      "global_active_monitor_limit_reached",
      MONITOR_GLOBAL_ACTIVE_LIMIT_MESSAGE,
    );
  }
  if (message.includes("global_monitor_limit_reached")) {
    return new ApiError(409, "global_monitor_limit_reached", MONITOR_GLOBAL_LIMIT_MESSAGE);
  }
  if (message.includes("monitor_limit_reached")) {
    return new ApiError(409, "monitor_limit_reached", MONITOR_USER_LIMIT_MESSAGE);
  }

  return null;
}

/** Colisão de slug é o único caso em que a criação pode tentar novamente. */
export function isUniqueSlugError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /UNIQUE constraint failed: monitors\.slug/iu.test(message);
}
