import { count, eq } from "drizzle-orm";

import { MAX_ACTIVE_MONITORS_GLOBAL, MAX_MONITORS_PER_USER } from "@/shared/constants";
import type { MonitorCreateInput } from "@/shared/schemas/monitors";
import type { MonitorDetailDto } from "@/shared/types";
import { validateDiscordWebhookUrl, validateMonitorUrl } from "@/shared/validation/monitors";

import type { Database } from "../../db/client";
import { monitors, type Monitor } from "../../db/schema";
import { ApiError } from "../../lib/errors";
import { buildMonitorDetailForRow } from "./detail";
import {
  isUniqueSlugError,
  mapMonitorTriggerError,
  MONITOR_GLOBAL_LIMIT_MESSAGE,
  MONITOR_USER_LIMIT_MESSAGE,
} from "./errors";
import { generateMonitorSlug } from "./slug";
import { encryptWebhookUrl } from "./webhook";

export interface CreateMonitorParams {
  db: Database;
  userId: string;
  input: MonitorCreateInput;
  webhookSecret: string;
  now?: number;
}

const MAX_SLUG_ATTEMPTS = 3;

/**
 * Cria um monitor ativo para o usuário.
 *
 * Os limites de 5 por usuário e 30 ativos no total são conferidos aqui para
 * mensagens amigáveis e garantidos de forma atômica pelos triggers do D1
 * (inclusive em requisições concorrentes).
 */
export async function createMonitorForUser({
  db,
  userId,
  input,
  webhookSecret,
  now = Date.now(),
}: CreateMonitorParams): Promise<MonitorDetailDto> {
  const name = input.name.trim();
  if (!name) {
    throw new ApiError(422, "validation_error", "Verifique os campos destacados.", {
      name: ["Informe um nome para o monitor."],
    });
  }

  const urlResult = validateMonitorUrl(input.url);
  if (!urlResult.ok) {
    throw new ApiError(422, "validation_error", "Verifique os campos destacados.", {
      url: [urlResult.message],
    });
  }

  let normalizedWebhook: string | null = null;
  if (input.webhookUrl !== undefined) {
    const webhookResult = validateDiscordWebhookUrl(input.webhookUrl);
    if (!webhookResult.ok) {
      throw new ApiError(422, "validation_error", "Verifique os campos destacados.", {
        webhookUrl: [webhookResult.message],
      });
    }
    normalizedWebhook = webhookResult.url;
  }

  const [userCountRow] = await db
    .select({ value: count() })
    .from(monitors)
    .where(eq(monitors.userId, userId));
  if (Number(userCountRow?.value ?? 0) >= MAX_MONITORS_PER_USER) {
    throw new ApiError(409, "monitor_limit_reached", MONITOR_USER_LIMIT_MESSAGE);
  }

  const [activeCountRow] = await db
    .select({ value: count() })
    .from(monitors)
    .where(eq(monitors.isPaused, false));
  if (Number(activeCountRow?.value ?? 0) >= MAX_ACTIVE_MONITORS_GLOBAL) {
    throw new ApiError(409, "global_monitor_limit_reached", MONITOR_GLOBAL_LIMIT_MESSAGE);
  }

  const webhookUrlEncrypted =
    normalizedWebhook === null ? null : await encryptWebhookUrl(webhookSecret, normalizedWebhook);

  let inserted: Monitor | undefined;
  for (let attempt = 0; attempt < MAX_SLUG_ATTEMPTS; attempt += 1) {
    try {
      [inserted] = await db
        .insert(monitors)
        .values({
          id: crypto.randomUUID(),
          userId,
          name,
          url: urlResult.url,
          slug: generateMonitorSlug(),
          webhookUrlEncrypted,
          isPaused: false,
          pausedAt: null,
          lastStatus: "unknown",
          nextCheckAt: now,
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      break;
    } catch (error) {
      if (isUniqueSlugError(error) && attempt < MAX_SLUG_ATTEMPTS - 1) {
        continue;
      }
      const mapped = mapMonitorTriggerError(error);
      if (mapped) {
        throw mapped;
      }
      throw error;
    }
  }

  if (!inserted) {
    throw new Error("Failed to create monitor after slug attempts");
  }

  return buildMonitorDetailForRow(db, inserted, now);
}
