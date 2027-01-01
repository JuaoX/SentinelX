import { z } from "zod";

import {
  MAX_MONITOR_NAME_LENGTH,
  MAX_MONITOR_URL_LENGTH,
  MAX_WEBHOOK_URL_LENGTH,
  validateDiscordWebhookUrl,
  validateMonitorUrl,
} from "../validation/monitors";

export const monitorStatusSchema = z.enum(["unknown", "up", "down"]);
export type MonitorStatus = z.infer<typeof monitorStatusSchema>;

export const checkErrorCodeSchema = z.enum([
  "timeout",
  "network",
  "tls",
  "http_status",
  "too_many_redirects",
  "blocked_url",
  "invalid_redirect",
  "unknown",
]);
export type CheckErrorCode = z.infer<typeof checkErrorCodeSchema>;

export const monitorRangeSchema = z.enum(["24h", "7d", "30d"]);
export type MonitorRange = z.infer<typeof monitorRangeSchema>;

/** Campos de entrada reutilizados pelo formulário e pela API. */
export const monitorNameSchema = z
  .string()
  .trim()
  .min(1, "Informe um nome para o monitor.")
  .max(MAX_MONITOR_NAME_LENGTH, "O nome pode ter no máximo 80 caracteres.");

export const monitorUrlSchema = z
  .string()
  .trim()
  .min(1, "Informe a URL do site.")
  .max(MAX_MONITOR_URL_LENGTH, "A URL pode ter no máximo 2048 caracteres.")
  .superRefine((value, ctx) => {
    const result = validateMonitorUrl(value);
    if (!result.ok) {
      ctx.addIssue({ code: "custom", message: result.message });
    }
  });

export const webhookUrlSchema = z
  .string()
  .trim()
  .min(1, "Informe uma URL de webhook do Discord.")
  .max(MAX_WEBHOOK_URL_LENGTH, "A URL do webhook pode ter no máximo 512 caracteres.")
  .superRefine((value, ctx) => {
    const result = validateDiscordWebhookUrl(value);
    if (!result.ok) {
      ctx.addIssue({ code: "custom", message: result.message });
    }
  });

export const monitorCreateSchema = z.object({
  name: monitorNameSchema,
  url: monitorUrlSchema,
  webhookUrl: webhookUrlSchema.optional(),
});
export type MonitorCreateInput = z.infer<typeof monitorCreateSchema>;

export const monitorUpdateSchema = z
  .object({
    name: monitorNameSchema.optional(),
    url: monitorUrlSchema.optional(),
    webhookUrl: webhookUrlSchema.nullable().optional(),
  })
  .refine(
    (value) =>
      value.name !== undefined || value.url !== undefined || value.webhookUrl !== undefined,
    { message: "Informe ao menos um campo para alterar." },
  );
export type MonitorUpdateInput = z.infer<typeof monitorUpdateSchema>;

export const monitorAvailabilitySchema = z.object({
  day: z.number().min(0).max(1).nullable(),
  week: z.number().min(0).max(1).nullable(),
  month: z.number().min(0).max(1).nullable(),
});
export type MonitorAvailabilityDto = z.infer<typeof monitorAvailabilitySchema>;

export const monitorSeriesPointSchema = z.object({
  at: z.number().int(),
  avgResponseTimeMs: z.number().nonnegative().nullable(),
});
export type MonitorSeriesPointDto = z.infer<typeof monitorSeriesPointSchema>;

export const monitorSeriesSchema = z.object({
  range: monitorRangeSchema,
  points: z.array(monitorSeriesPointSchema),
});
export type MonitorSeriesDto = z.infer<typeof monitorSeriesSchema>;

export const incidentSchema = z.object({
  id: z.string().min(1),
  startedAt: z.number().int(),
  openedAt: z.number().int(),
  resolvedAt: z.number().int().nullable(),
  causeCode: checkErrorCodeSchema.nullable(),
  causeHttpStatus: z.number().int().nullable(),
});
export type IncidentDto = z.infer<typeof incidentSchema>;

/** Item da listagem do painel com disponibilidade das últimas 24 horas. */
export const monitorListItemSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  url: z.string().min(1),
  slug: z.string().min(1),
  isPaused: z.boolean(),
  lastStatus: monitorStatusSchema,
  lastCheckedAt: z.number().int().nullable(),
  availability24h: z.number().min(0).max(1).nullable(),
});
export type MonitorListItemDto = z.infer<typeof monitorListItemSchema>;

export const monitorDetailSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  url: z.string().min(1),
  slug: z.string().min(1),
  webhook: z.object({ hasWebhook: z.boolean() }),
  isPaused: z.boolean(),
  pausedAt: z.number().int().nullable(),
  lastStatus: monitorStatusSchema,
  lastHttpStatus: z.number().int().nullable(),
  lastResponseTimeMs: z.number().int().nonnegative().nullable(),
  lastErrorCode: checkErrorCodeSchema.nullable(),
  lastCheckedAt: z.number().int().nullable(),
  nextCheckAt: z.number().int().nullable(),
  consecutiveFailures: z.number().int().nonnegative(),
  createdAt: z.number().int(),
  updatedAt: z.number().int(),
  availability: monitorAvailabilitySchema,
  openIncident: incidentSchema.nullable(),
});
export type MonitorDetailDto = z.infer<typeof monitorDetailSchema>;

export const monitorListResponseSchema = z.object({
  monitors: z.array(monitorListItemSchema),
  limits: z.object({
    perUser: z.number().int().positive(),
    globalActive: z.number().int().positive(),
  }),
});
export type MonitorListResponse = z.infer<typeof monitorListResponseSchema>;

export const monitorDetailResponseSchema = z.object({
  monitor: monitorDetailSchema,
  series: monitorSeriesSchema,
});
export type MonitorDetailResponse = z.infer<typeof monitorDetailResponseSchema>;

export const monitorMutationResponseSchema = z.object({
  monitor: monitorDetailSchema,
});
export type MonitorMutationResponse = z.infer<typeof monitorMutationResponseSchema>;

export const monitorIncidentsResponseSchema = z.object({
  incidents: z.array(incidentSchema),
});
export type MonitorIncidentsResponse = z.infer<typeof monitorIncidentsResponseSchema>;

/**
 * Projeção pública de um monitor: apenas o que pode aparecer em `/status/:slug`.
 * Nunca inclui id interno, URL completa (com caminho/query), dono ou webhook.
 */
export const publicMonitorSchema = z.object({
  name: z.string().min(1),
  hostname: z.string().min(1),
  status: monitorStatusSchema,
  isPaused: z.boolean(),
  lastCheckedAt: z.number().int().nullable(),
  availability: monitorAvailabilitySchema,
  openIncident: incidentSchema.nullable(),
});
export type PublicMonitorDto = z.infer<typeof publicMonitorSchema>;

export const publicStatusResponseSchema = z.object({
  monitor: publicMonitorSchema,
  series: monitorSeriesSchema,
  incidents: z.array(incidentSchema),
});
export type PublicStatusResponse = z.infer<typeof publicStatusResponseSchema>;
