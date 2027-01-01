import { CHECK_INTERVAL_MS } from "@/shared/constants";

import type { Database } from "../../db/client";
import { utcDayKey } from "../monitors/availability";
import type { MonitorCheckResult } from "./executor";

/** Campos do monitor necessários para aplicar o resultado de uma verificação. */
export interface DueMonitor {
  id: string;
  url: string;
  consecutiveFailures: number;
  firstFailureAt: number | null;
}

// A URL também precisa bater: se o dono editar o endereço durante o `fetch`,
// o resultado antigo não pode contaminar o estado nem o resumo do novo endereço.
const ACTIVE_MONITOR_EXISTS =
  "EXISTS (SELECT 1 FROM monitors WHERE id = ? AND url = ? AND is_paused = 0)";

const INSERT_CHECK_SQL = `
  INSERT INTO checks (monitor_id, checked_at, status, http_status, response_time_ms, error_code)
  SELECT ?, ?, ?, ?, ?, ?
  WHERE ${ACTIVE_MONITOR_EXISTS}
`;

const UPDATE_MONITOR_SQL = `
  UPDATE monitors
  SET last_status = ?,
      last_http_status = ?,
      last_response_time_ms = ?,
      last_error_code = ?,
      last_checked_at = ?,
      next_check_at = ?,
      consecutive_failures = ?,
      first_failure_at = ?,
      updated_at = ?
  WHERE id = ? AND url = ? AND is_paused = 0
`;

// O `WHERE` antes do `ON CONFLICT` evita a ambiguidade de parsing do SQLite em
// `INSERT ... SELECT ... ON CONFLICT` e condiciona o resumo a monitor ativo.
const UPSERT_SUMMARY_SQL = `
  INSERT INTO daily_summaries
    (monitor_id, day, total_checks, up_checks, response_time_sum_ms, response_time_count, updated_at)
  SELECT ?, ?, 1, ?, ?, ?, ?
  WHERE ${ACTIVE_MONITOR_EXISTS}
  ON CONFLICT(monitor_id, day) DO UPDATE SET
    total_checks = daily_summaries.total_checks + 1,
    up_checks = daily_summaries.up_checks + excluded.up_checks,
    response_time_sum_ms = daily_summaries.response_time_sum_ms + excluded.response_time_sum_ms,
    response_time_count = daily_summaries.response_time_count + excluded.response_time_count,
    updated_at = excluded.updated_at
`;

export interface PersistCheckEntry {
  monitor: DueMonitor;
  result: MonitorCheckResult;
}

/**
 * Monta as instruções do lote atômico de uma verificação.
 *
 * Todas as escritas são condicionadas a `is_paused = 0` e à mesma URL lida antes
 * do `fetch` (via `EXISTS` ou `WHERE`), então um monitor pausado, excluído ou
 * editado durante a verificação não recebe verificação, atualização de estado
 * nem contagem no resumo diário.
 */
export function buildCheckStatements(
  db: Database,
  entry: PersistCheckEntry,
  scheduledTime: number,
): D1PreparedStatement[] {
  const { monitor, result } = entry;
  const isUp = result.status === "up";
  const nextFailures = isUp ? 0 : monitor.consecutiveFailures + 1;
  const nextFirstFailureAt = isUp ? null : (monitor.firstFailureAt ?? result.checkedAt);
  const nextCheckAt = scheduledTime + CHECK_INTERVAL_MS;
  const day = utcDayKey(result.checkedAt);
  const responseTimeMs = result.responseTimeMs;
  const measuredSample = responseTimeMs !== null ? 1 : 0;

  return [
    db.$client
      .prepare(INSERT_CHECK_SQL)
      .bind(
        monitor.id,
        result.checkedAt,
        result.status,
        result.httpStatus,
        responseTimeMs,
        result.errorCode,
        monitor.id,
        monitor.url,
      ),
    db.$client
      .prepare(UPDATE_MONITOR_SQL)
      .bind(
        result.status,
        result.httpStatus,
        responseTimeMs,
        result.errorCode,
        result.checkedAt,
        nextCheckAt,
        nextFailures,
        nextFirstFailureAt,
        result.checkedAt,
        monitor.id,
        monitor.url,
      ),
    db.$client
      .prepare(UPSERT_SUMMARY_SQL)
      .bind(
        monitor.id,
        day,
        isUp ? 1 : 0,
        responseTimeMs ?? 0,
        measuredSample,
        result.checkedAt,
        monitor.id,
        monitor.url,
      ),
  ];
}

/** Persiste todas as verificações do lote em uma única transação D1. */
export async function persistCheckResults(
  db: Database,
  entries: PersistCheckEntry[],
  scheduledTime: number,
): Promise<void> {
  if (entries.length === 0) {
    return;
  }

  const statements = entries.flatMap((entry) => buildCheckStatements(db, entry, scheduledTime));
  await db.$client.batch(statements);
}
