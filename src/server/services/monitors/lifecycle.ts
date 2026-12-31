import { and, count, eq } from "drizzle-orm";

import { MAX_ACTIVE_MONITORS_GLOBAL } from "@/shared/constants";
import type { MonitorDetailDto } from "@/shared/types";

import type { Database } from "../../db/client";
import { monitors } from "../../db/schema";
import { ApiError } from "../../lib/errors";
import { buildMonitorDetailForRow } from "./detail";
import { mapMonitorTriggerError, MONITOR_GLOBAL_ACTIVE_LIMIT_MESSAGE } from "./errors";
import { findOwnedMonitorRow } from "./queries";

export interface LifecycleParams {
  db: Database;
  userId: string;
  monitorId: string;
  now?: number;
}

/**
 * Pausa o monitor: nenhuma verificação é feita, `next_check_at` fica nulo e o
 * tempo de pausa não entra na disponibilidade. Um incidente aberto permanece.
 */
export async function pauseMonitorForUser({
  db,
  userId,
  monitorId,
  now = Date.now(),
}: LifecycleParams): Promise<MonitorDetailDto | null> {
  const row = await findOwnedMonitorRow(db, userId, monitorId);
  if (!row) {
    return null;
  }
  if (row.isPaused) {
    return buildMonitorDetailForRow(db, row, now);
  }

  const [updated] = await db
    .update(monitors)
    .set({ isPaused: true, pausedAt: now, nextCheckAt: null, updatedAt: now })
    .where(and(eq(monitors.id, monitorId), eq(monitors.userId, userId)))
    .returning();

  if (!updated) {
    return null;
  }
  return buildMonitorDetailForRow(db, updated, now);
}

/**
 * Retoma o monitor, agendando a verificação para agora. O trigger do D1 impede
 * passar de 30 monitores ativos no total; o erro vira o mesmo 409 amigável.
 */
export async function resumeMonitorForUser({
  db,
  userId,
  monitorId,
  now = Date.now(),
}: LifecycleParams): Promise<MonitorDetailDto | null> {
  const row = await findOwnedMonitorRow(db, userId, monitorId);
  if (!row) {
    return null;
  }
  if (!row.isPaused) {
    return buildMonitorDetailForRow(db, row, now);
  }

  const [activeCountRow] = await db
    .select({ value: count() })
    .from(monitors)
    .where(eq(monitors.isPaused, false));
  if (Number(activeCountRow?.value ?? 0) >= MAX_ACTIVE_MONITORS_GLOBAL) {
    throw new ApiError(
      409,
      "global_active_monitor_limit_reached",
      MONITOR_GLOBAL_ACTIVE_LIMIT_MESSAGE,
    );
  }

  let updated;
  try {
    [updated] = await db
      .update(monitors)
      .set({ isPaused: false, pausedAt: null, nextCheckAt: now, updatedAt: now })
      .where(and(eq(monitors.id, monitorId), eq(monitors.userId, userId)))
      .returning();
  } catch (error) {
    const mapped = mapMonitorTriggerError(error);
    if (mapped) {
      throw mapped;
    }
    throw error;
  }

  if (!updated) {
    return null;
  }
  return buildMonitorDetailForRow(db, updated, now);
}

/** Exclui o monitor; verificações, resumos, incidentes e alertas caem em cascata. */
export async function deleteMonitorForUser(
  db: Database,
  userId: string,
  monitorId: string,
): Promise<boolean> {
  const deleted = await db
    .delete(monitors)
    .where(and(eq(monitors.id, monitorId), eq(monitors.userId, userId)))
    .returning({ id: monitors.id });
  return deleted.length > 0;
}
