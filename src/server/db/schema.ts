import { sql } from "drizzle-orm";
import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

import type { MonitorStatus } from "@/shared/schemas/monitors";

/**
 * Usuários autenticados via GitHub. Guardamos só o mínimo público do perfil.
 */
export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  githubId: text("github_id").notNull().unique(),
  login: text("login").notNull(),
  name: text("name"),
  avatarUrl: text("avatar_url"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

/**
 * Sessões opacas. Apenas o hash SHA-256 do token fica no banco.
 */
export const sessions = sqliteTable(
  "sessions",
  {
    tokenHash: text("token_hash").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: integer("expires_at").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [
    index("idx_sessions_user_id").on(table.userId),
    index("idx_sessions_expires_at").on(table.expiresAt),
  ],
);

/**
 * Monitores dos usuários. `pausedAt` registra o início da pausa atual e
 * `nextCheckAt` fica nulo enquanto o monitor está pausado.
 */
export const monitors = sqliteTable(
  "monitors",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    url: text("url").notNull(),
    slug: text("slug").notNull().unique(),
    webhookUrlEncrypted: text("webhook_url_encrypted"),
    isPaused: integer("is_paused", { mode: "boolean" }).notNull().default(false),
    pausedAt: integer("paused_at"),
    lastStatus: text("last_status").$type<MonitorStatus>().notNull().default("unknown"),
    lastHttpStatus: integer("last_http_status"),
    lastResponseTimeMs: integer("last_response_time_ms"),
    lastErrorCode: text("last_error_code"),
    lastCheckedAt: integer("last_checked_at"),
    nextCheckAt: integer("next_check_at"),
    consecutiveFailures: integer("consecutive_failures").notNull().default(0),
    firstFailureAt: integer("first_failure_at"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    index("idx_monitors_user_created").on(table.userId, table.createdAt),
    index("idx_monitors_due")
      .on(table.nextCheckAt)
      .where(sql`${table.isPaused} = 0`),
  ],
);

export type CheckErrorCode =
  | "timeout"
  | "network"
  | "tls"
  | "http_status"
  | "too_many_redirects"
  | "blocked_url"
  | "invalid_redirect"
  | "unknown";

/**
 * Verificações detalhadas (retenção de 7 dias). O índice composto cobre a
 * janela de 24 h, o gráfico e a limpeza por monitor.
 */
export const checks = sqliteTable(
  "checks",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    monitorId: text("monitor_id")
      .notNull()
      .references(() => monitors.id, { onDelete: "cascade" }),
    checkedAt: integer("checked_at").notNull(),
    status: text("status").$type<"up" | "down">().notNull(),
    httpStatus: integer("http_status"),
    responseTimeMs: integer("response_time_ms"),
    errorCode: text("error_code").$type<CheckErrorCode>(),
  },
  (table) => [index("idx_checks_monitor_checked").on(table.monitorId, table.checkedAt)],
);

/**
 * Resumos diários em UTC (retenção de 30 dias) usados nas janelas de 7 d e 30 d.
 */
export const dailySummaries = sqliteTable(
  "daily_summaries",
  {
    monitorId: text("monitor_id")
      .notNull()
      .references(() => monitors.id, { onDelete: "cascade" }),
    day: text("day").notNull(),
    totalChecks: integer("total_checks").notNull().default(0),
    upChecks: integer("up_checks").notNull().default(0),
    responseTimeSumMs: integer("response_time_sum_ms").notNull().default(0),
    responseTimeCount: integer("response_time_count").notNull().default(0),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.monitorId, table.day] }),
    index("idx_daily_summaries_day").on(table.day),
  ],
);

/**
 * Incidentes: abertos na 2ª falha consecutiva e resolvidos no primeiro sucesso.
 * O índice único parcial garante no máximo um incidente aberto por monitor.
 */
export const incidents = sqliteTable(
  "incidents",
  {
    id: text("id").primaryKey(),
    monitorId: text("monitor_id")
      .notNull()
      .references(() => monitors.id, { onDelete: "cascade" }),
    startedAt: integer("started_at").notNull(),
    openedAt: integer("opened_at").notNull(),
    resolvedAt: integer("resolved_at"),
    causeCode: text("cause_code").$type<CheckErrorCode>(),
    causeHttpStatus: integer("cause_http_status"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    index("idx_incidents_monitor_started").on(table.monitorId, table.startedAt),
    uniqueIndex("idx_incidents_one_open")
      .on(table.monitorId)
      .where(sql`${table.resolvedAt} IS NULL`),
  ],
);

/**
 * Outbox de alertas do Discord. Cada incidente pode gerar no máximo um alerta
 * de abertura e um de recuperação.
 */
export const notifications = sqliteTable(
  "notifications",
  {
    id: text("id").primaryKey(),
    incidentId: text("incident_id")
      .notNull()
      .references(() => incidents.id, { onDelete: "cascade" }),
    kind: text("kind").$type<"opened" | "resolved">().notNull(),
    status: text("status").$type<"pending" | "sent" | "failed">().notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: integer("next_attempt_at").notNull(),
    sentAt: integer("sent_at"),
    lastErrorCode: text("last_error_code"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("idx_notifications_incident_kind").on(table.incidentId, table.kind),
    index("idx_notifications_pending")
      .on(table.nextAttemptAt)
      .where(sql`${table.status} = 'pending'`),
  ],
);

/**
 * Contadores de rate limit por janela fixa. Chaves incluem hash de IP ou id de usuário.
 */
export const rateLimits = sqliteTable(
  "rate_limits",
  {
    key: text("key").primaryKey(),
    windowStart: integer("window_start").notNull(),
    count: integer("count").notNull(),
    expiresAt: integer("expires_at").notNull(),
  },
  (table) => [index("idx_rate_limits_expires").on(table.expiresAt)],
);

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type Monitor = typeof monitors.$inferSelect;
export type NewMonitor = typeof monitors.$inferInsert;
export type Session = typeof sessions.$inferSelect;
