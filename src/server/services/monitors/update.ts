import { and, eq } from "drizzle-orm";

import type { MonitorUpdateInput } from "@/shared/schemas/monitors";
import type { MonitorDetailDto } from "@/shared/types";
import { validateDiscordWebhookUrl, validateMonitorUrl } from "@/shared/validation/monitors";

import type { Database } from "../../db/client";
import { monitors } from "../../db/schema";
import { ApiError } from "../../lib/errors";
import { buildMonitorDetailForRow } from "./detail";
import { findOwnedMonitorRow } from "./queries";
import { encryptWebhookUrl } from "./webhook";

export interface UpdateMonitorParams {
  db: Database;
  userId: string;
  monitorId: string;
  input: MonitorUpdateInput;
  webhookSecret: string;
  now?: number;
}

/**
 * Edita nome, URL e webhook do monitor.
 *
 * - `webhookUrl` ausente mantém o webhook; `null` remove; string substitui.
 * - Alterar a URL zera falhas e status para "aguardando verificação" e agenda
 *   uma nova verificação, mas preserva um incidente aberto.
 */
export async function updateMonitorForUser({
  db,
  userId,
  monitorId,
  input,
  webhookSecret,
  now = Date.now(),
}: UpdateMonitorParams): Promise<MonitorDetailDto | null> {
  const row = await findOwnedMonitorRow(db, userId, monitorId);
  if (!row) {
    return null;
  }

  const patch: Partial<typeof monitors.$inferInsert> = { updatedAt: now };

  if (input.name !== undefined) {
    const name = input.name.trim();
    if (!name) {
      throw new ApiError(422, "validation_error", "Verifique os campos destacados.", {
        name: ["Informe um nome para o monitor."],
      });
    }
    patch.name = name;
  }

  if (input.url !== undefined) {
    const urlResult = validateMonitorUrl(input.url);
    if (!urlResult.ok) {
      throw new ApiError(422, "validation_error", "Verifique os campos destacados.", {
        url: [urlResult.message],
      });
    }

    if (urlResult.url !== row.url) {
      patch.url = urlResult.url;
      patch.lastStatus = "unknown";
      patch.lastHttpStatus = null;
      patch.lastResponseTimeMs = null;
      patch.lastErrorCode = null;
      patch.lastCheckedAt = null;
      patch.consecutiveFailures = 0;
      patch.firstFailureAt = null;
      patch.nextCheckAt = row.isPaused ? null : now;
    }
  }

  if (input.webhookUrl !== undefined) {
    if (input.webhookUrl === null) {
      patch.webhookUrlEncrypted = null;
    } else {
      const webhookResult = validateDiscordWebhookUrl(input.webhookUrl);
      if (!webhookResult.ok) {
        throw new ApiError(422, "validation_error", "Verifique os campos destacados.", {
          webhookUrl: [webhookResult.message],
        });
      }
      patch.webhookUrlEncrypted = await encryptWebhookUrl(webhookSecret, webhookResult.url);
    }
  }

  const [updated] = await db
    .update(monitors)
    .set(patch)
    .where(and(eq(monitors.id, monitorId), eq(monitors.userId, userId)))
    .returning();

  if (!updated) {
    return null;
  }

  return buildMonitorDetailForRow(db, updated, now);
}
