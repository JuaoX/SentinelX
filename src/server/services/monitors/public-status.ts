import { eq } from "drizzle-orm";

import type { MonitorRange, PublicStatusResponse } from "@/shared/types";

import type { Database } from "../../db/client";
import { monitors } from "../../db/schema";
import { getMonitorAvailability, getMonitorSeries } from "./availability";
import { getOpenIncidentForMonitor, listIncidentsForMonitor } from "./incidents";

/** Quantidade máxima de incidentes expostos na página pública. */
export const PUBLIC_INCIDENTS_LIMIT = 20;

/** Prefixo reservado para as páginas públicas de exemplo (`demo-*`). */
export const RESERVED_DEMO_SLUG_PREFIX = "demo-";

function hostOf(rawUrl: string): string {
  try {
    return new URL(rawUrl).host;
  } catch {
    return rawUrl;
  }
}

/**
 * Monta a projeção pública de um monitor pelo slug.
 *
 * O resultado contém somente nome, hostname (sem caminho/query), status,
 * disponibilidade, série do período e incidentes. Nunca inclui id interno,
 * URL completa, dados do dono ou webhook. Slugs `demo-*` são reservados e
 * respondem como inexistentes, mesmo que alguém tente criá-los no banco.
 */
export async function getPublicStatusBySlug(
  db: Database,
  slug: string,
  range: MonitorRange,
  now: number = Date.now(),
): Promise<PublicStatusResponse | null> {
  if (!slug || slug.startsWith(RESERVED_DEMO_SLUG_PREFIX)) {
    return null;
  }

  const [row] = await db
    .select({
      id: monitors.id,
      name: monitors.name,
      url: monitors.url,
      lastStatus: monitors.lastStatus,
      isPaused: monitors.isPaused,
      lastCheckedAt: monitors.lastCheckedAt,
    })
    .from(monitors)
    .where(eq(monitors.slug, slug))
    .limit(1);

  if (!row) {
    return null;
  }

  const [availability, openIncident, series, incidents] = await Promise.all([
    getMonitorAvailability(db, row.id, now),
    getOpenIncidentForMonitor(db, row.id),
    getMonitorSeries(db, row.id, range, now),
    listIncidentsForMonitor(db, row.id, PUBLIC_INCIDENTS_LIMIT),
  ]);

  return {
    monitor: {
      name: row.name,
      hostname: hostOf(row.url),
      status: row.lastStatus,
      isPaused: row.isPaused,
      lastCheckedAt: row.lastCheckedAt,
      availability,
      openIncident,
    },
    series,
    incidents,
  };
}
