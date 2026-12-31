import { and, desc, eq, isNull } from "drizzle-orm";

import type { IncidentDto } from "@/shared/types";

import type { Database } from "../../db/client";
import { incidents } from "../../db/schema";
import { findOwnedMonitorRow, toIncidentDto } from "./queries";

export async function getOpenIncidentForMonitor(
  db: Database,
  monitorId: string,
): Promise<IncidentDto | null> {
  const [row] = await db
    .select()
    .from(incidents)
    .where(and(eq(incidents.monitorId, monitorId), isNull(incidents.resolvedAt)))
    .limit(1);
  return row ? toIncidentDto(row) : null;
}

/** Histórico do monitor, do mais recente para o mais antigo (máximo de 50 por padrão). */
export async function listIncidentsForMonitor(
  db: Database,
  monitorId: string,
  limit = 50,
): Promise<IncidentDto[]> {
  const rows = await db
    .select()
    .from(incidents)
    .where(eq(incidents.monitorId, monitorId))
    .orderBy(desc(incidents.startedAt), desc(incidents.id))
    .limit(limit);
  return rows.map(toIncidentDto);
}

/** Igual à listagem, mas exige que o monitor pertença ao usuário (senão `null` → 404). */
export async function listIncidentsForUser(
  db: Database,
  userId: string,
  monitorId: string,
  limit = 50,
): Promise<IncidentDto[] | null> {
  const row = await findOwnedMonitorRow(db, userId, monitorId);
  if (!row) {
    return null;
  }
  return listIncidentsForMonitor(db, monitorId, limit);
}
