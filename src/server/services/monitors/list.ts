import { asc, desc, eq, sql } from "drizzle-orm";

import type { MonitorListItemDto } from "@/shared/types";

import type { Database } from "../../db/client";
import { monitors } from "../../db/schema";
import { DAY_MS } from "./availability";

/**
 * Lista apenas os monitores do usuário autenticado, já com a disponibilidade
 * das últimas 24 horas (calculada sobre as verificações detalhadas).
 * A cláusula `user_id = ?` é obrigatória em toda leitura de monitores do painel.
 */
export async function listMonitorsForUser(
  db: Database,
  userId: string,
  now: number = Date.now(),
): Promise<MonitorListItemDto[]> {
  const rows = await db
    .select({
      id: monitors.id,
      name: monitors.name,
      url: monitors.url,
      slug: monitors.slug,
      isPaused: monitors.isPaused,
      lastStatus: monitors.lastStatus,
      lastCheckedAt: monitors.lastCheckedAt,
      availability24h: sql<number | null>`(
        SELECT CASE
          WHEN COUNT(*) = 0 THEN NULL
          ELSE CAST(SUM(CASE WHEN status = 'up' THEN 1 ELSE 0 END) AS REAL) / COUNT(*)
        END
        FROM checks
        WHERE checks.monitor_id = monitors.id
          AND checks.checked_at >= ${now - DAY_MS}
          AND checks.checked_at <= ${now}
      )`,
    })
    .from(monitors)
    .where(eq(monitors.userId, userId))
    .orderBy(desc(monitors.createdAt), asc(monitors.id));

  return rows.map((row) => ({
    ...row,
    availability24h: row.availability24h === null ? null : Number(row.availability24h),
  }));
}
