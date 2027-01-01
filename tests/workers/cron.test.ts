import { describe, expect, it } from "vitest";

import {
  isMaintenanceMinute,
  runScheduled,
  SELECT_DUE_MONITORS_SQL,
} from "@/server/cron/scheduled";
import { createDb } from "@/server/db/client";
import workerEntry from "@/server/index";
import type { FetchLike } from "@/server/lib/fetch";
import {
  CHECK_CLEANUP_BATCH_SIZE,
  cleanupExpiredData,
  DELETE_EXPIRED_CHECKS_SQL,
  DELETE_EXPIRED_RATE_LIMITS_SQL,
  DELETE_EXPIRED_SESSIONS_SQL,
  DELETE_OLD_SUMMARIES_SQL,
} from "@/server/services/maintenance/cleanup";
import {
  CHECK_INTERVAL_MS,
  CHECKS_RETENTION_MS,
  RATE_LIMIT_RETENTION_MS,
} from "@/shared/constants";

import { insertMonitor, insertUser, testBindings, testDb } from "./helpers";

const db = createDb(testDb);
const REGULAR_TIME = Date.UTC(2027, 0, 10, 12, 5, 0);
const MAINTENANCE_TIME = Date.UTC(2027, 0, 10, 12, 0, 0);

function okFetch(statusFor: (url: string) => number = () => 200): FetchLike {
  return async (input) => new Response(null, { status: statusFor(String(input)) });
}

async function createDueMonitors(
  count: number,
  scheduledTime: number,
  options: { urlPrefix?: string } = {},
): Promise<Array<{ id: string; url: string }>> {
  const monitors: Array<{ id: string; url: string }> = [];
  let remaining = count;
  let index = 0;

  while (remaining > 0) {
    const user = await insertUser();
    const inUser = Math.min(5, remaining);
    for (let slot = 0; slot < inUser; slot += 1) {
      const url = `https://${options.urlPrefix ?? "site"}-${index}.example.com/`;
      const id = await insertMonitor(testDb, user.id, {
        url,
        nextCheckAt: scheduledTime - 10_000 + index * 1_000,
        now: scheduledTime - 60_000,
      });
      monitors.push({ id, url });
      index += 1;
    }
    remaining -= inUser;
  }

  return monitors;
}

async function readMonitor(id: string) {
  return testDb
    .prepare(
      `SELECT last_status, last_http_status, last_response_time_ms, last_error_code,
              last_checked_at, next_check_at, consecutive_failures, first_failure_at, updated_at
       FROM monitors WHERE id = ?`,
    )
    .bind(id)
    .first<{
      last_status: string;
      last_http_status: number | null;
      last_response_time_ms: number | null;
      last_error_code: string | null;
      last_checked_at: number | null;
      next_check_at: number | null;
      consecutive_failures: number;
      first_failure_at: number | null;
      updated_at: number;
    }>();
}

describe("cron de verificação", () => {
  it("identifica o minuto fixo de manutenção a cada hora", () => {
    expect(isMaintenanceMinute(MAINTENANCE_TIME)).toBe(true);
    expect(isMaintenanceMinute(MAINTENANCE_TIME + 59_000)).toBe(true);
    expect(isMaintenanceMinute(MAINTENANCE_TIME + 60_000)).toBe(false);
    expect(isMaintenanceMinute(REGULAR_TIME)).toBe(false);
  });

  it("verifica apenas monitores ativos e vencidos, persistindo estado, verificação e resumo", async () => {
    const user = await insertUser();
    const now = REGULAR_TIME + 1_000;
    const upId = await insertMonitor(testDb, user.id, {
      url: "https://up.example.com/",
      nextCheckAt: REGULAR_TIME - 2_000,
      now: REGULAR_TIME - 60_000,
    });
    const downId = await insertMonitor(testDb, user.id, {
      url: "https://down.example.com/",
      nextCheckAt: REGULAR_TIME - 3_000,
      now: REGULAR_TIME - 60_000,
    });
    const futureId = await insertMonitor(testDb, user.id, {
      url: "https://future.example.com/",
      nextCheckAt: REGULAR_TIME + 1,
      now: REGULAR_TIME - 60_000,
    });
    const pausedId = await insertMonitor(testDb, user.id, {
      url: "https://paused.example.com/",
      paused: true,
      nextCheckAt: REGULAR_TIME - 5_000,
      now: REGULAR_TIME - 60_000,
    });

    const requested: string[] = [];
    const result = await runScheduled({
      db,
      webhookSecret: testBindings.WEBHOOK_ENCRYPTION_KEY,
      scheduledTime: REGULAR_TIME,
      fetchImpl: async (input) => {
        const url = String(input);
        requested.push(url);
        return new Response(null, { status: url.includes("down.") ? 503 : 200 });
      },
      clock: () => now,
    });

    expect(result).toEqual({
      scheduledTime: REGULAR_TIME,
      maintenance: false,
      due: 2,
      checked: 2,
      alerts: { due: 0, sent: 0, retried: 0, failed: 0 },
      cleanup: null,
    });
    expect([...requested].sort()).toEqual(["https://down.example.com/", "https://up.example.com/"]);

    expect(await readMonitor(upId)).toEqual({
      last_status: "up",
      last_http_status: 200,
      last_response_time_ms: 0,
      last_error_code: null,
      last_checked_at: now,
      next_check_at: REGULAR_TIME + CHECK_INTERVAL_MS,
      consecutive_failures: 0,
      first_failure_at: null,
      updated_at: now,
    });
    expect(await readMonitor(downId)).toEqual({
      last_status: "down",
      last_http_status: 503,
      last_response_time_ms: 0,
      last_error_code: "http_status",
      last_checked_at: now,
      next_check_at: REGULAR_TIME + CHECK_INTERVAL_MS,
      consecutive_failures: 1,
      first_failure_at: now,
      updated_at: now,
    });
    expect(await readMonitor(futureId)).toMatchObject({
      last_status: "unknown",
      last_checked_at: null,
      next_check_at: REGULAR_TIME + 1,
    });
    expect(await readMonitor(pausedId)).toMatchObject({
      last_status: "unknown",
      last_checked_at: null,
      next_check_at: REGULAR_TIME - 5_000,
    });

    const checks = await testDb
      .prepare(
        "SELECT monitor_id, checked_at, status, http_status, response_time_ms, error_code FROM checks ORDER BY monitor_id",
      )
      .all();
    expect(checks.results).toHaveLength(2);
    expect(checks.results).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          monitor_id: upId,
          status: "up",
          http_status: 200,
          error_code: null,
          checked_at: now,
        }),
        expect.objectContaining({
          monitor_id: downId,
          status: "down",
          http_status: 503,
          error_code: "http_status",
          checked_at: now,
        }),
      ]),
    );

    const summaries = await testDb
      .prepare(
        `SELECT monitor_id, day, total_checks, up_checks, response_time_sum_ms,
                response_time_count, updated_at
         FROM daily_summaries ORDER BY monitor_id`,
      )
      .all();
    expect(summaries.results).toHaveLength(2);
    expect(summaries.results).toEqual(
      expect.arrayContaining([
        {
          monitor_id: upId,
          day: "2027-01-10",
          total_checks: 1,
          up_checks: 1,
          response_time_sum_ms: 0,
          response_time_count: 1,
          updated_at: now,
        },
        {
          monitor_id: downId,
          day: "2027-01-10",
          total_checks: 1,
          up_checks: 0,
          response_time_sum_ms: 0,
          response_time_count: 1,
          updated_at: now,
        },
      ]),
    );
  });

  it("conta falhas consecutivas, preserva o início da queda e zera tudo no primeiro sucesso", async () => {
    const user = await insertUser();
    const monitorId = await insertMonitor(testDb, user.id, {
      url: "https://flaky.example.com/",
      nextCheckAt: REGULAR_TIME,
      now: REGULAR_TIME - 60_000,
    });

    const outcomes = [
      { increment: 80, status: 503 },
      { increment: 35, status: 500 },
      { increment: 120, status: 200 },
    ];
    const outcomesLeft = [...outcomes];
    let clock = REGULAR_TIME;

    const runNext = () => {
      const scheduledTime = clock;
      return runScheduled({
        db,
        webhookSecret: testBindings.WEBHOOK_ENCRYPTION_KEY,
        scheduledTime,
        fetchImpl: async () => {
          const outcome = outcomesLeft.shift();
          if (!outcome) {
            throw new Error("Verificação inesperada");
          }
          clock += outcome.increment;
          return new Response(null, { status: outcome.status });
        },
        clock: () => clock,
      });
    };

    const first = await runNext();
    expect(first.checked).toBe(1);
    expect(await readMonitor(monitorId)).toMatchObject({
      last_status: "down",
      last_http_status: 503,
      last_response_time_ms: 80,
      last_error_code: "http_status",
      last_checked_at: REGULAR_TIME + 80,
      next_check_at: REGULAR_TIME + CHECK_INTERVAL_MS,
      consecutive_failures: 1,
      first_failure_at: REGULAR_TIME + 80,
    });

    clock = REGULAR_TIME + CHECK_INTERVAL_MS;
    const second = await runNext();
    expect(second.checked).toBe(1);
    expect(await readMonitor(monitorId)).toMatchObject({
      last_status: "down",
      last_http_status: 500,
      last_response_time_ms: 35,
      last_checked_at: clock,
      next_check_at: REGULAR_TIME + 2 * CHECK_INTERVAL_MS,
      consecutive_failures: 2,
      first_failure_at: REGULAR_TIME + 80,
    });

    clock = REGULAR_TIME + 2 * CHECK_INTERVAL_MS;
    const third = await runNext();
    expect(third.checked).toBe(1);
    expect(await readMonitor(monitorId)).toMatchObject({
      last_status: "up",
      last_http_status: 200,
      last_response_time_ms: 120,
      last_error_code: null,
      last_checked_at: clock,
      next_check_at: REGULAR_TIME + 3 * CHECK_INTERVAL_MS,
      consecutive_failures: 0,
      first_failure_at: null,
    });

    const summary = await testDb
      .prepare(
        `SELECT total_checks, up_checks, response_time_sum_ms, response_time_count
         FROM daily_summaries WHERE monitor_id = ? AND day = '2027-01-10'`,
      )
      .bind(monitorId)
      .first();
    expect(summary).toEqual({
      total_checks: 3,
      up_checks: 1,
      response_time_sum_ms: 235,
      response_time_count: 3,
    });
  });

  it("respeita o lote de 6 monitores por minuto nos minutos comuns", async () => {
    const monitors = await createDueMonitors(7, REGULAR_TIME);
    const requested: string[] = [];

    const result = await runScheduled({
      db,
      webhookSecret: testBindings.WEBHOOK_ENCRYPTION_KEY,
      scheduledTime: REGULAR_TIME,
      fetchImpl: async (input) => {
        requested.push(String(input));
        return new Response(null, { status: 200 });
      },
      clock: () => REGULAR_TIME + 1_000,
    });

    expect(result.due).toBe(6);
    expect(result.checked).toBe(6);
    expect(requested).toHaveLength(6);
    expect([...requested].sort()).toEqual(
      monitors
        .slice(0, 6)
        .map((monitor) => monitor.url)
        .sort(),
    );

    const remaining = await testDb
      .prepare(
        "SELECT COUNT(*) AS total FROM monitors WHERE last_checked_at IS NULL AND next_check_at < ?",
      )
      .bind(REGULAR_TIME + 1_000)
      .first<{ total: number }>();
    expect(remaining?.total).toBe(1);
  });

  it("no minuto de manutenção reduz o lote para 5 e limpa dados expirados", async () => {
    const monitors = await createDueMonitors(6, MAINTENANCE_TIME);
    const firstMonitor = monitors[0];
    expect(firstMonitor).toBeDefined();
    if (!firstMonitor) {
      return;
    }

    await testDb
      .prepare(
        "INSERT INTO checks (monitor_id, checked_at, status, http_status) VALUES (?, ?, 'up', 200)",
      )
      .bind(firstMonitor.id, MAINTENANCE_TIME - CHECKS_RETENTION_MS - 1)
      .run();

    const result = await runScheduled({
      db,
      webhookSecret: testBindings.WEBHOOK_ENCRYPTION_KEY,
      scheduledTime: MAINTENANCE_TIME,
      fetchImpl: okFetch(),
      clock: () => MAINTENANCE_TIME + 1_000,
    });

    expect(result.maintenance).toBe(true);
    expect(result.due).toBe(5);
    expect(result.checked).toBe(5);
    expect(result.alerts).toEqual({ due: 0, sent: 0, retried: 0, failed: 0 });
    expect(result.cleanup).toEqual({
      checksDeleted: 1,
      summariesDeleted: 0,
      sessionsDeleted: 0,
      rateLimitsDeleted: 0,
    });

    const rows = await testDb
      .prepare("SELECT COUNT(*) AS total, MIN(checked_at) AS oldest FROM checks")
      .first<{ total: number; oldest: number }>();
    expect(rows).toEqual({ total: 5, oldest: MAINTENANCE_TIME + 1_000 });
  });

  it("descarta resultados de monitores pausados, excluídos ou editados durante o fetch", async () => {
    const user = await insertUser();
    const options = { nextCheckAt: REGULAR_TIME, now: REGULAR_TIME - 60_000 };
    const activeId = await insertMonitor(testDb, user.id, {
      ...options,
      url: "https://active.example.com/",
    });
    const pausedId = await insertMonitor(testDb, user.id, {
      ...options,
      url: "https://paused-later.example.com/",
    });
    const deletedId = await insertMonitor(testDb, user.id, {
      ...options,
      url: "https://deleted-later.example.com/",
    });
    const editedId = await insertMonitor(testDb, user.id, {
      ...options,
      url: "https://edited-old.example.com/",
    });

    let mutations: Promise<unknown> | null = null;
    const mutateDuringFetch = () => {
      mutations ??= testDb.batch([
        testDb
          .prepare(
            "UPDATE monitors SET is_paused = 1, paused_at = ?, next_check_at = NULL WHERE id = ?",
          )
          .bind(REGULAR_TIME, pausedId),
        testDb.prepare("DELETE FROM monitors WHERE id = ?").bind(deletedId),
        testDb
          .prepare(
            `UPDATE monitors
             SET url = 'https://edited-new.example.com/', last_status = 'unknown',
                 last_checked_at = NULL, consecutive_failures = 0, first_failure_at = NULL,
                 next_check_at = ?
             WHERE id = ?`,
          )
          .bind(REGULAR_TIME + 1, editedId),
      ]);
      return mutations;
    };

    const result = await runScheduled({
      db,
      webhookSecret: testBindings.WEBHOOK_ENCRYPTION_KEY,
      scheduledTime: REGULAR_TIME,
      fetchImpl: async () => {
        await mutateDuringFetch();
        return new Response(null, { status: 500 });
      },
      clock: () => REGULAR_TIME + 1_000,
    });

    expect(result.due).toBe(4);
    expect(result.checked).toBe(4);

    expect(await readMonitor(activeId)).toMatchObject({
      last_status: "down",
      last_http_status: 500,
      last_error_code: "http_status",
      consecutive_failures: 1,
      last_checked_at: REGULAR_TIME + 1_000,
    });
    expect(await readMonitor(pausedId)).toMatchObject({
      last_status: "unknown",
      last_checked_at: null,
      consecutive_failures: 0,
    });
    expect(await readMonitor(editedId)).toMatchObject({
      last_status: "unknown",
      last_checked_at: null,
      consecutive_failures: 0,
      next_check_at: REGULAR_TIME + 1,
    });
    expect(await readMonitor(deletedId)).toBeNull();

    const checkRows = await testDb
      .prepare("SELECT monitor_id FROM checks ORDER BY monitor_id")
      .all<{ monitor_id: string }>();
    expect(checkRows.results).toEqual([{ monitor_id: activeId }]);

    const summaryRows = await testDb
      .prepare("SELECT monitor_id, total_checks FROM daily_summaries")
      .all();
    expect(summaryRows.results).toEqual([{ monitor_id: activeId, total_checks: 1 }]);
  });

  it("expõe o handler scheduled do Worker e executa a manutenção pelo waitUntil", async () => {
    const staleExpiry = MAINTENANCE_TIME - RATE_LIMIT_RETENTION_MS - 1;
    await testDb
      .prepare(
        "INSERT INTO rate_limits (key, window_start, count, expires_at) VALUES ('stale', ?, 1, ?)",
      )
      .bind(staleExpiry - 60_000, staleExpiry)
      .run();

    const pending: Promise<unknown>[] = [];
    const ctx = {
      waitUntil(promise: Promise<unknown>) {
        pending.push(promise);
      },
      passThroughOnException() {
        // Não usado neste teste.
      },
    } as unknown as ExecutionContext;

    await workerEntry.scheduled(
      { scheduledTime: MAINTENANCE_TIME, cron: "* * * * *", noRetry() {} } as ScheduledController,
      testBindings,
      ctx,
    );
    await Promise.all(pending);

    const remaining = await testDb
      .prepare("SELECT COUNT(*) AS total FROM rate_limits WHERE key = 'stale'")
      .first<{ total: number }>();
    expect(remaining?.total).toBe(0);
  });
});

describe("limpeza de dados expirados", () => {
  const cleanupTime = Date.UTC(2027, 0, 15, 12, 0, 0);
  const checksCutoff = cleanupTime - CHECKS_RETENTION_MS;
  const rateLimitCutoff = cleanupTime - RATE_LIMIT_RETENTION_MS;

  it("remove verificações, resumos, sessões e rate limits expirados preservando os limites", async () => {
    const user = await insertUser();
    const monitorId = await insertMonitor(testDb, user.id);

    const insertCheck = (checkedAt: number) =>
      testDb
        .prepare(
          "INSERT INTO checks (monitor_id, checked_at, status, http_status) VALUES (?, ?, 'up', 200)",
        )
        .bind(monitorId, checkedAt)
        .run();
    await insertCheck(checksCutoff - 1);
    await insertCheck(checksCutoff);
    await insertCheck(cleanupTime);

    const insertSummary = (day: string) =>
      testDb
        .prepare(
          "INSERT INTO daily_summaries (monitor_id, day, total_checks, up_checks, updated_at) VALUES (?, ?, 1, 1, ?)",
        )
        .bind(monitorId, day, cleanupTime)
        .run();
    await insertSummary("2026-12-16");
    await insertSummary("2026-12-17");
    await insertSummary("2027-01-15");

    const insertSession = (tokenHash: string, expiresAt: number) =>
      testDb
        .prepare(
          "INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)",
        )
        .bind(tokenHash, user.id, expiresAt, cleanupTime - 60_000)
        .run();
    await insertSession("expired-session", cleanupTime);
    await insertSession("valid-session", cleanupTime + 1);

    const insertRateLimit = (key: string, expiresAt: number) =>
      testDb
        .prepare(
          "INSERT INTO rate_limits (key, window_start, count, expires_at) VALUES (?, ?, 1, ?)",
        )
        .bind(key, cleanupTime - 120_000, expiresAt)
        .run();
    await insertRateLimit("expired-rate-limit", rateLimitCutoff);
    await insertRateLimit("valid-rate-limit", rateLimitCutoff + 1);

    const result = await cleanupExpiredData(db, cleanupTime);

    expect(result).toEqual({
      checksDeleted: 1,
      summariesDeleted: 1,
      sessionsDeleted: 1,
      rateLimitsDeleted: 1,
    });

    const checkRows = await testDb
      .prepare("SELECT checked_at FROM checks ORDER BY checked_at")
      .all<{ checked_at: number }>();
    expect(checkRows.results).toEqual([{ checked_at: checksCutoff }, { checked_at: cleanupTime }]);

    const summaryRows = await testDb
      .prepare("SELECT day FROM daily_summaries ORDER BY day")
      .all<{ day: string }>();
    expect(summaryRows.results).toEqual([{ day: "2026-12-17" }, { day: "2027-01-15" }]);

    const sessionRows = await testDb
      .prepare("SELECT token_hash FROM sessions ORDER BY token_hash")
      .all<{ token_hash: string }>();
    expect(sessionRows.results).toEqual([{ token_hash: "valid-session" }]);

    const rateLimitRows = await testDb
      .prepare("SELECT key FROM rate_limits ORDER BY key")
      .all<{ key: string }>();
    expect(rateLimitRows.results).toEqual([{ key: "valid-rate-limit" }]);
  });

  it("limita a remoção de verificações por monitor a 500 linhas por limpeza", async () => {
    const user = await insertUser();
    const monitorId = await insertMonitor(testDb, user.id);
    const totalOld = CHECK_CLEANUP_BATCH_SIZE + 5;
    const checkedAt = checksCutoff - 10_000;

    const statements: D1PreparedStatement[] = [];
    for (let index = 0; index < totalOld; index += 1) {
      statements.push(
        testDb
          .prepare(
            "INSERT INTO checks (monitor_id, checked_at, status, http_status) VALUES (?, ?, 'up', 200)",
          )
          .bind(monitorId, checkedAt + index),
      );
    }
    statements.push(
      testDb
        .prepare(
          "INSERT INTO checks (monitor_id, checked_at, status, http_status) VALUES (?, ?, 'up', 200)",
        )
        .bind(monitorId, cleanupTime),
    );
    await testDb.batch(statements);

    const first = await cleanupExpiredData(db, cleanupTime);
    expect(first.checksDeleted).toBe(CHECK_CLEANUP_BATCH_SIZE);

    const afterFirst = await testDb
      .prepare(
        "SELECT COUNT(*) AS total, SUM(CASE WHEN checked_at < ? THEN 1 ELSE 0 END) AS old FROM checks WHERE monitor_id = ?",
      )
      .bind(checksCutoff, monitorId)
      .first<{ total: number; old: number }>();
    expect(afterFirst).toEqual({ total: 6, old: 5 });

    const second = await cleanupExpiredData(db, cleanupTime);
    expect(second.checksDeleted).toBe(5);
    const afterSecond = await testDb
      .prepare("SELECT COUNT(*) AS total FROM checks WHERE monitor_id = ?")
      .bind(monitorId)
      .first<{ total: number }>();
    expect(afterSecond?.total).toBe(1);
  });
});

describe("planos de consulta (EXPLAIN QUERY PLAN)", () => {
  async function queryPlan(sql: string, ...binds: unknown[]): Promise<string> {
    const rows = await testDb
      .prepare(`EXPLAIN QUERY PLAN ${sql}`)
      .bind(...binds)
      .all<{ detail: string }>();
    return rows.results.map((row) => row.detail).join("\n");
  }

  it("usa o índice parcial de monitores vencidos", async () => {
    const plan = await queryPlan(SELECT_DUE_MONITORS_SQL, REGULAR_TIME, 6);
    expect(plan).toContain("idx_monitors_due");
  });

  it("usa os índices de retenção na limpeza", async () => {
    expect(await queryPlan(DELETE_EXPIRED_CHECKS_SQL, "monitor", checksCutoff(), 500)).toContain(
      "idx_checks_monitor_checked",
    );
    expect(await queryPlan(DELETE_OLD_SUMMARIES_SQL, "2026-12-17")).toContain(
      "idx_daily_summaries_day",
    );
    expect(await queryPlan(DELETE_EXPIRED_SESSIONS_SQL, REGULAR_TIME)).toContain(
      "idx_sessions_expires_at",
    );
    expect(await queryPlan(DELETE_EXPIRED_RATE_LIMITS_SQL, REGULAR_TIME)).toContain(
      "idx_rate_limits_expires",
    );
  });
});

function checksCutoff(): number {
  return REGULAR_TIME - CHECKS_RETENTION_MS;
}
