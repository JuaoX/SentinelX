import {
  CHECKS_RETENTION_MS,
  DAILY_SUMMARIES_RETENTION_DAYS,
  RATE_LIMIT_RETENTION_MS,
} from "@/shared/constants";

import type { Database } from "../../db/client";
import { DAY_MS, startOfUtcDay, utcDayKey } from "../monitors/availability";

/** Máximo de verificações expiradas removidas por monitor em cada limpeza horária. */
export const CHECK_CLEANUP_BATCH_SIZE = 500;

export interface CleanupResult {
  checksDeleted: number;
  summariesDeleted: number;
  sessionsDeleted: number;
  rateLimitsDeleted: number;
}

export const DELETE_EXPIRED_CHECKS_SQL = `
  DELETE FROM checks
  WHERE id IN (
    SELECT id FROM checks
    WHERE monitor_id = ? AND checked_at < ?
    ORDER BY checked_at, id
    LIMIT ?
  )
`;

export const DELETE_OLD_SUMMARIES_SQL = "DELETE FROM daily_summaries WHERE day < ?";
export const DELETE_EXPIRED_SESSIONS_SQL = "DELETE FROM sessions WHERE expires_at <= ?";
export const DELETE_EXPIRED_RATE_LIMITS_SQL = "DELETE FROM rate_limits WHERE expires_at <= ?";

/**
 * Limpeza horária de dados expirados:
 * - verificações detalhadas com mais de 7 dias (por monitor, usando o índice
 *   composto e em lotes de até 500 linhas por monitor);
 * - resumos diários anteriores à janela de 30 dias UTC (incluindo hoje);
 * - sessões expiradas e contadores de rate limit expirados há mais de 1 hora.
 *
 * Tudo roda em um único `batch()`: uma leitura dos monitores + um lote atômico.
 */
export async function cleanupExpiredData(db: Database, now: number): Promise<CleanupResult> {
  const checksCutoff = now - CHECKS_RETENTION_MS;
  const firstKeptDay = utcDayKey(
    startOfUtcDay(now) - (DAILY_SUMMARIES_RETENTION_DAYS - 1) * DAY_MS,
  );
  const rateLimitCutoff = now - RATE_LIMIT_RETENTION_MS;

  const monitorRows = await db.$client
    .prepare("SELECT id FROM monitors ORDER BY id")
    .all<{ id: string }>();
  const monitorIds = monitorRows.results.map((row) => row.id);

  const statements: D1PreparedStatement[] = monitorIds.map((monitorId) =>
    db.$client
      .prepare(DELETE_EXPIRED_CHECKS_SQL)
      .bind(monitorId, checksCutoff, CHECK_CLEANUP_BATCH_SIZE),
  );
  statements.push(
    db.$client.prepare(DELETE_OLD_SUMMARIES_SQL).bind(firstKeptDay),
    db.$client.prepare(DELETE_EXPIRED_SESSIONS_SQL).bind(now),
    db.$client.prepare(DELETE_EXPIRED_RATE_LIMITS_SQL).bind(rateLimitCutoff),
  );

  const results = await db.$client.batch(statements);
  const changes = (index: number): number => Number(results[index]?.meta.changes ?? 0);
  let checksDeleted = 0;
  for (let index = 0; index < monitorIds.length; index += 1) {
    checksDeleted += changes(index);
  }

  return {
    checksDeleted,
    summariesDeleted: changes(monitorIds.length),
    sessionsDeleted: changes(monitorIds.length + 1),
    rateLimitsDeleted: changes(monitorIds.length + 2),
  };
}
