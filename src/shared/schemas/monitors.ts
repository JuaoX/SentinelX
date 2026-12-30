import { z } from "zod";

export const monitorStatusSchema = z.enum(["unknown", "up", "down"]);
export type MonitorStatus = z.infer<typeof monitorStatusSchema>;

/** Resumo mínimo da listagem usada nesta fase (será expandido com disponibilidade). */
export const monitorListItemSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  url: z.string().min(1),
  isPaused: z.boolean(),
  lastStatus: monitorStatusSchema,
  lastCheckedAt: z.number().int().nullable(),
});
export type MonitorListItemDto = z.infer<typeof monitorListItemSchema>;

export const monitorListResponseSchema = z.object({
  monitors: z.array(monitorListItemSchema),
  limits: z.object({
    perUser: z.number().int().positive(),
    globalActive: z.number().int().positive(),
  }),
});
export type MonitorListResponse = z.infer<typeof monitorListResponseSchema>;
