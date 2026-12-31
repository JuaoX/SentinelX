import { and, eq } from "drizzle-orm";

import type { IncidentDto, MonitorAvailabilityDto, MonitorDetailDto } from "@/shared/types";

import type { Database } from "../../db/client";
import { monitors, type Incident, type Monitor } from "../../db/schema";

export const EMPTY_AVAILABILITY: MonitorAvailabilityDto = { day: null, week: null, month: null };

/**
 * Busca um monitor exigindo que pertença ao usuário. Toda operação interna de
 * leitura/escrita usa este filtro; outro dono resulta em `null` (404 na rota).
 */
export async function findOwnedMonitorRow(
  db: Database,
  userId: string,
  monitorId: string,
): Promise<Monitor | null> {
  const [row] = await db
    .select()
    .from(monitors)
    .where(and(eq(monitors.id, monitorId), eq(monitors.userId, userId)))
    .limit(1);
  return row ?? null;
}

export function toIncidentDto(row: Incident): IncidentDto {
  return {
    id: row.id,
    startedAt: row.startedAt,
    openedAt: row.openedAt,
    resolvedAt: row.resolvedAt,
    causeCode: row.causeCode,
    causeHttpStatus: row.causeHttpStatus,
  };
}

export function toMonitorDetailDto(
  row: Monitor,
  availability: MonitorAvailabilityDto,
  openIncident: IncidentDto | null,
): MonitorDetailDto {
  return {
    id: row.id,
    name: row.name,
    url: row.url,
    slug: row.slug,
    webhook: { hasWebhook: row.webhookUrlEncrypted !== null },
    isPaused: row.isPaused,
    pausedAt: row.pausedAt,
    lastStatus: row.lastStatus,
    lastHttpStatus: row.lastHttpStatus,
    lastResponseTimeMs: row.lastResponseTimeMs,
    lastErrorCode: row.lastErrorCode,
    lastCheckedAt: row.lastCheckedAt,
    nextCheckAt: row.nextCheckAt,
    consecutiveFailures: row.consecutiveFailures,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    availability,
    openIncident,
  };
}
