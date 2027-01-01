import type { CheckErrorCode } from "@/shared/schemas/monitors";

/**
 * Estado do monitor relevante para a regra de incidentes. `openIncidentId` é o
 * incidente aberto atual, se existir (o D1 garante no máximo um por monitor).
 */
export interface IncidentRuleState {
  consecutiveFailures: number;
  firstFailureAt: number | null;
  openIncidentId: string | null;
}

/** Resultado resumido de uma verificação, sem detalhes de transporte. */
export interface IncidentCheckOutcome {
  status: "up" | "down";
  httpStatus: number | null;
  errorCode: CheckErrorCode | null;
  /** Momento em que a verificação terminou (ms UTC). */
  checkedAt: number;
}

export type IncidentTransition =
  | { type: "none" }
  | {
      type: "open";
      /** Horário da primeira falha da sequência. */
      startedAt: number;
      /** Horário da segunda falha consecutiva que abre o incidente. */
      openedAt: number;
      causeCode: CheckErrorCode | null;
      causeHttpStatus: number | null;
      notification: "opened";
    }
  | {
      type: "resolve";
      resolvedAt: number;
      notification: "resolved";
    };

export interface IncidentRuleResult {
  consecutiveFailures: number;
  firstFailureAt: number | null;
  transition: IncidentTransition;
}

/**
 * Regra pura de incidentes:
 * - sucesso zera a sequência de falhas e fecha um incidente aberto;
 * - a 1ª falha só guarda o início da sequência;
 * - a 2ª falha consecutiva (ou qualquer falha depois de já haver 1+) sem
 *   incidente aberto abre o incidente, contando desde a 1ª falha;
 * - com incidente aberto, novas falhas não criam outro incidente nem alerta.
 *
 * Pausar não executa a regra; editar a URL zera a sequência, mas mantém o
 * incidente aberto até a primeira verificação bem-sucedida da nova URL.
 */
export function evaluateIncidentRule(
  previous: IncidentRuleState,
  outcome: IncidentCheckOutcome,
): IncidentRuleResult {
  if (outcome.status === "up") {
    return {
      consecutiveFailures: 0,
      firstFailureAt: null,
      transition:
        previous.openIncidentId === null
          ? { type: "none" }
          : { type: "resolve", resolvedAt: outcome.checkedAt, notification: "resolved" },
    };
  }

  const previousFailures = Math.max(0, previous.consecutiveFailures);
  const consecutiveFailures = previousFailures + 1;
  const firstFailureAt = previous.firstFailureAt ?? outcome.checkedAt;

  if (previous.openIncidentId !== null) {
    return {
      consecutiveFailures,
      firstFailureAt,
      transition: { type: "none" },
    };
  }

  if (previousFailures >= 1) {
    return {
      consecutiveFailures,
      firstFailureAt,
      transition: {
        type: "open",
        startedAt: firstFailureAt,
        openedAt: outcome.checkedAt,
        causeCode: outcome.errorCode,
        causeHttpStatus: outcome.httpStatus,
        notification: "opened",
      },
    };
  }

  return {
    consecutiveFailures,
    firstFailureAt,
    transition: { type: "none" },
  };
}
