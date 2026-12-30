import { asc, desc, eq } from "drizzle-orm";

import type { MonitorListItemDto } from "@/shared/types";

import type { Database } from "../../db/client";
import { monitors } from "../../db/schema";

/**
 * Lista apenas os monitores do usuário autenticado. A cláusula `user_id = ?` é
 * obrigatória em toda leitura de monitores do painel.
 */
export async function listMonitorsForUser(
  db: Database,
  userId: string,
): Promise<MonitorListItemDto[]> {
  return db
    .select({
      id: monitors.id,
      name: monitors.name,
      url: monitors.url,
      isPaused: monitors.isPaused,
      lastStatus: monitors.lastStatus,
      lastCheckedAt: monitors.lastCheckedAt,
    })
    .from(monitors)
    .where(eq(monitors.userId, userId))
    .orderBy(desc(monitors.createdAt), asc(monitors.id));
}
