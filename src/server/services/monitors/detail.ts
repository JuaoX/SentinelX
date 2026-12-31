import type { MonitorDetailDto, MonitorDetailResponse, MonitorRange } from "@/shared/types";

import type { Database } from "../../db/client";
import type { Monitor } from "../../db/schema";
import { getMonitorAvailability, getMonitorSeries } from "./availability";
import { getOpenIncidentForMonitor } from "./incidents";
import { findOwnedMonitorRow, toMonitorDetailDto } from "./queries";

/** Monta o DTO completo de um monitor já autorizado (uso interno dos serviços). */
export async function buildMonitorDetailForRow(
  db: Database,
  row: Monitor,
  now: number,
): Promise<MonitorDetailDto> {
  const [availability, openIncident] = await Promise.all([
    getMonitorAvailability(db, row.id, now),
    getOpenIncidentForMonitor(db, row.id),
  ]);

  return toMonitorDetailDto(row, availability, openIncident);
}

/** Detalhe + série do período solicitado; `null` quando não existe ou é de outro dono. */
export async function getMonitorDetailForUser(
  db: Database,
  userId: string,
  monitorId: string,
  range: MonitorRange,
  now: number = Date.now(),
): Promise<MonitorDetailResponse | null> {
  const row = await findOwnedMonitorRow(db, userId, monitorId);
  if (!row) {
    return null;
  }

  const [availability, openIncident, series] = await Promise.all([
    getMonitorAvailability(db, row.id, now),
    getOpenIncidentForMonitor(db, row.id),
    getMonitorSeries(db, row.id, range, now),
  ]);

  return {
    monitor: toMonitorDetailDto(row, availability, openIncident),
    series,
  };
}
