import {
  MAINTENANCE_MINUTE,
  MAINTENANCE_MONITOR_BATCH_SIZE,
  MONITOR_BATCH_SIZE,
} from "@/shared/constants";

import type { Database } from "../db/client";
import type { FetchLike } from "../lib/fetch";
import {
  deliverPendingNotifications,
  type DeliverNotificationsResult,
} from "../services/alerts/delivery";
import { defaultFetch, runMonitorCheck, type MonitorCheckResult } from "../services/check/executor";
import {
  persistCheckResults,
  type DueMonitor,
  type PersistCheckEntry,
} from "../services/check/persist";
import { cleanupExpiredData, type CleanupResult } from "../services/maintenance/cleanup";

export interface RunScheduledParams {
  db: Database;
  /** Chave usada para descriptografar webhooks do Discord na entrega dos alertas. */
  webhookSecret: string;
  /** Horário agendado da invocação do cron (ms UTC). */
  scheduledTime: number;
  fetchImpl?: FetchLike;
  /** Relógio usado pelo executor para tempos de resposta e `checked_at`. */
  clock?: () => number;
}

export interface ScheduledRunResult {
  scheduledTime: number;
  maintenance: boolean;
  due: number;
  checked: number;
  alerts: DeliverNotificationsResult;
  cleanup: CleanupResult | null;
}

export const SELECT_DUE_MONITORS_SQL = `
  SELECT id, url, consecutive_failures, first_failure_at,
         (
           SELECT id FROM incidents
           WHERE incidents.monitor_id = monitors.id AND incidents.resolved_at IS NULL
           LIMIT 1
         ) AS open_incident_id
  FROM monitors
  WHERE is_paused = 0 AND next_check_at <= ?
  ORDER BY next_check_at ASC, id ASC
  LIMIT ?
`;

interface DueMonitorRow {
  id: string;
  url: string;
  consecutive_failures: number;
  first_failure_at: number | null;
  open_incident_id: string | null;
}

/** A limpeza horária roda uma vez por hora, no minuto fixo configurado (UTC). */
export function isMaintenanceMinute(scheduledTime: number): boolean {
  return new Date(scheduledTime).getUTCMinutes() === MAINTENANCE_MINUTE;
}

function toDueMonitor(row: DueMonitorRow): DueMonitor {
  return {
    id: row.id,
    url: row.url,
    consecutiveFailures: row.consecutive_failures,
    firstFailureAt: row.first_failure_at,
    openIncidentId: row.open_incident_id,
  };
}

/**
 * Execução do Cron Trigger (a cada minuto):
 * 1. busca até 6 monitores ativos vencidos (5 no minuto da limpeza);
 * 2. verifica todos em paralelo com orçamento de 10 s cada;
 * 3. grava verificações, estado, resumos, incidentes e outbox em um único batch;
 * 4. tenta entregar até 3 alertas pendentes ao Discord;
 * 5. no minuto fixo de cada hora, remove dados expirados em lote limitado.
 */
export async function runScheduled({
  db,
  webhookSecret,
  scheduledTime,
  fetchImpl = defaultFetch,
  clock = () => Date.now(),
}: RunScheduledParams): Promise<ScheduledRunResult> {
  const maintenance = isMaintenanceMinute(scheduledTime);
  const batchSize = maintenance ? MAINTENANCE_MONITOR_BATCH_SIZE : MONITOR_BATCH_SIZE;

  const dueResult = await db.$client
    .prepare(SELECT_DUE_MONITORS_SQL)
    .bind(scheduledTime, batchSize)
    .all<DueMonitorRow>();
  const dueMonitors = dueResult.results.map(toDueMonitor);

  const entries: PersistCheckEntry[] = await Promise.all(
    dueMonitors.map(async (monitor) => {
      let result: MonitorCheckResult;
      try {
        result = await runMonitorCheck(monitor.url, { fetchImpl, now: clock });
      } catch {
        result = {
          status: "down",
          httpStatus: null,
          responseTimeMs: null,
          errorCode: "unknown",
          checkedAt: clock(),
        };
      }
      return { monitor, result };
    }),
  );

  await persistCheckResults(db, entries, scheduledTime);

  const alerts = await deliverPendingNotifications({
    db,
    webhookSecret,
    now: clock(),
    fetchImpl,
  });

  // Se não há monitores vencidos, alertas pendentes e não é minuto de limpeza, termina sem mais escritas.
  const cleanup = maintenance ? await cleanupExpiredData(db, scheduledTime) : null;

  return {
    scheduledTime,
    maintenance,
    due: dueMonitors.length,
    checked: entries.length,
    alerts,
    cleanup,
  };
}
