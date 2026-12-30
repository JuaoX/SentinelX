import { describe, expect, it } from "vitest";

import { insertMonitor, insertUser, testDb } from "./helpers";

describe("schema D1 e triggers de limite", () => {
  it("aplica todas as migrações no D1 de teste", async () => {
    const tables = await testDb
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name != 'd1_migrations' ORDER BY name",
      )
      .all<{ name: string }>();

    expect(tables.results.map((row) => row.name)).toEqual([
      "checks",
      "daily_summaries",
      "incidents",
      "monitors",
      "notifications",
      "rate_limits",
      "sessions",
      "users",
    ]);
  });

  it("bloqueia o 6º monitor do mesmo usuário com monitor_limit_reached", async () => {
    const user = await insertUser();
    for (let index = 0; index < 5; index += 1) {
      await insertMonitor(testDb, user.id, { paused: index === 4 });
    }

    await expect(insertMonitor(testDb, user.id)).rejects.toThrow(/monitor_limit_reached/);
    const count = await testDb
      .prepare("SELECT COUNT(*) AS total FROM monitors WHERE user_id = ?")
      .bind(user.id)
      .first<{ total: number }>();
    expect(count?.total).toBe(5);
  });

  it("bloqueia o 31º monitor ativo global, mas permite criar pausado", async () => {
    const users = [];
    for (let index = 0; index < 6; index += 1) {
      users.push(await insertUser());
    }
    for (const user of users) {
      for (let index = 0; index < 5; index += 1) {
        await insertMonitor(testDb, user.id);
      }
    }

    const extraUser = await insertUser();
    await expect(insertMonitor(testDb, extraUser.id)).rejects.toThrow(
      /global_monitor_limit_reached/,
    );

    const pausedId = await insertMonitor(testDb, extraUser.id, { paused: true });
    expect(pausedId).toBeTruthy();

    await expect(
      testDb
        .prepare("UPDATE monitors SET is_paused = 0, paused_at = NULL WHERE id = ?")
        .bind(pausedId)
        .run(),
    ).rejects.toThrow(/global_active_monitor_limit_reached/);
  });

  it("pausar libera vaga e retomar volta a ocupá-la", async () => {
    const users = [];
    for (let index = 0; index < 6; index += 1) {
      users.push(await insertUser());
    }
    let firstMonitorId = "";
    for (const [userIndex, user] of users.entries()) {
      for (let index = 0; index < 5; index += 1) {
        const monitorId = await insertMonitor(testDb, user.id);
        if (userIndex === 0 && index === 0) {
          firstMonitorId = monitorId;
        }
      }
    }

    const pausedUser = await insertUser();
    const pausedId = await insertMonitor(testDb, pausedUser.id, { paused: true });

    await testDb
      .prepare("UPDATE monitors SET is_paused = 1, paused_at = ? WHERE id = ?")
      .bind(Date.now(), firstMonitorId)
      .run();

    await testDb
      .prepare("UPDATE monitors SET is_paused = 0, paused_at = NULL WHERE id = ?")
      .bind(pausedId)
      .run();

    await expect(insertMonitor(testDb, pausedUser.id)).rejects.toThrow(
      /global_monitor_limit_reached/,
    );
  });

  it("garante no máximo um incidente aberto por monitor e um alerta por tipo", async () => {
    const user = await insertUser();
    const monitorId = await insertMonitor(testDb, user.id);
    const now = Date.now();
    const insertIncident = (id: string, resolvedAt: number | null) =>
      testDb
        .prepare(
          `INSERT INTO incidents (id, monitor_id, started_at, opened_at, resolved_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(id, monitorId, now, now, resolvedAt, now, now)
        .run();

    const openIncidentId = crypto.randomUUID();
    await insertIncident(openIncidentId, null);
    await expect(insertIncident(crypto.randomUUID(), null)).rejects.toThrow(/UNIQUE/i);

    await testDb
      .prepare("UPDATE incidents SET resolved_at = ? WHERE id = ?")
      .bind(now + 1000, openIncidentId)
      .run();
    await insertIncident(crypto.randomUUID(), null);

    const insertNotification = (id: string, incidentId: string, kind: string) =>
      testDb
        .prepare(
          `INSERT INTO notifications (id, incident_id, kind, next_attempt_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .bind(id, incidentId, kind, now, now, now)
        .run();

    await insertNotification(crypto.randomUUID(), openIncidentId, "opened");
    await expect(insertNotification(crypto.randomUUID(), openIncidentId, "opened")).rejects.toThrow(
      /UNIQUE/i,
    );
    await insertNotification(crypto.randomUUID(), openIncidentId, "resolved");
  });

  it("remove dados dependentes em cascata ao excluir o monitor", async () => {
    const user = await insertUser();
    const monitorId = await insertMonitor(testDb, user.id);
    const now = Date.now();
    const incidentId = crypto.randomUUID();

    await testDb
      .prepare(
        "INSERT INTO checks (monitor_id, checked_at, status, http_status, response_time_ms) VALUES (?, ?, 'up', 200, 123)",
      )
      .bind(monitorId, now)
      .run();
    await testDb
      .prepare(
        "INSERT INTO daily_summaries (monitor_id, day, total_checks, up_checks, updated_at) VALUES (?, '2026-12-30', 1, 1, ?)",
      )
      .bind(monitorId, now)
      .run();
    await testDb
      .prepare(
        `INSERT INTO incidents (id, monitor_id, started_at, opened_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .bind(incidentId, monitorId, now, now, now, now)
      .run();
    await testDb
      .prepare(
        `INSERT INTO notifications (id, incident_id, kind, next_attempt_at, created_at, updated_at)
         VALUES (?, ?, 'opened', ?, ?, ?)`,
      )
      .bind(crypto.randomUUID(), incidentId, now, now, now)
      .run();

    await testDb.prepare("DELETE FROM monitors WHERE id = ?").bind(monitorId).run();

    const counts = await testDb
      .prepare(
        `SELECT
           (SELECT COUNT(*) FROM checks WHERE monitor_id = ?) AS checks,
           (SELECT COUNT(*) FROM daily_summaries WHERE monitor_id = ?) AS summaries,
           (SELECT COUNT(*) FROM incidents WHERE monitor_id = ?) AS incidents,
           (SELECT COUNT(*) FROM notifications) AS notifications`,
      )
      .bind(monitorId, monitorId, monitorId)
      .first<{ checks: number; summaries: number; incidents: number; notifications: number }>();

    expect(counts).toEqual({ checks: 0, summaries: 0, incidents: 0, notifications: 0 });
  });
});
