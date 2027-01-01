import { describe, expect, it } from "vitest";

import { runScheduled } from "@/server/cron/scheduled";
import { createDb } from "@/server/db/client";
import type { FetchLike } from "@/server/lib/fetch";
import { evaluateIncidentRule, type IncidentRuleState } from "@/server/services/incidents/rules";
import { pauseMonitorForUser, resumeMonitorForUser } from "@/server/services/monitors/lifecycle";
import { encryptWebhookUrl } from "@/server/services/monitors/webhook";
import { CHECK_INTERVAL_MS } from "@/shared/constants";
import type { CheckErrorCode } from "@/shared/schemas/monitors";

import { insertMonitor, insertUser, testBindings, testDb } from "./helpers";

const db = createDb(testDb);
const T0 = Date.UTC(2027, 0, 10, 12, 5, 0);
const WEBHOOK = "https://discord.com/api/webhooks/123456789012345678/TokenSecreto_AbC-123";

const BASE: IncidentRuleState = {
  consecutiveFailures: 0,
  firstFailureAt: null,
  openIncidentId: null,
};

function up(checkedAt = 1_000) {
  return {
    status: "up" as const,
    httpStatus: 200,
    errorCode: null,
    checkedAt,
  };
}

function down(
  checkedAt = 1_000,
  options: { httpStatus?: number | null; errorCode?: CheckErrorCode | null } = {},
) {
  return {
    status: "down" as const,
    httpStatus: options.httpStatus === undefined ? 503 : options.httpStatus,
    errorCode: options.errorCode === undefined ? "http_status" : options.errorCode,
    checkedAt,
  };
}

describe("regras puras de incidente", () => {
  it("sem falhas: sucesso zera a sequência e não cria incidente", () => {
    expect(evaluateIncidentRule(BASE, up(500))).toEqual({
      consecutiveFailures: 0,
      firstFailureAt: null,
      transition: { type: "none" },
    });
  });

  it("a primeira falha guarda o horário e não abre incidente nem alerta", () => {
    expect(evaluateIncidentRule(BASE, down(1_000))).toEqual({
      consecutiveFailures: 1,
      firstFailureAt: 1_000,
      transition: { type: "none" },
    });
  });

  it("a segunda falha consecutiva abre o incidente contando desde a primeira", () => {
    expect(
      evaluateIncidentRule(
        { consecutiveFailures: 1, firstFailureAt: 1_000, openIncidentId: null },
        down(2_000, { httpStatus: 500 }),
      ),
    ).toEqual({
      consecutiveFailures: 2,
      firstFailureAt: 1_000,
      transition: {
        type: "open",
        startedAt: 1_000,
        openedAt: 2_000,
        causeCode: "http_status",
        causeHttpStatus: 500,
        notification: "opened",
      },
    });
  });

  it("falhas seguintes com incidente aberto não abrem outro incidente", () => {
    expect(
      evaluateIncidentRule(
        { consecutiveFailures: 2, firstFailureAt: 1_000, openIncidentId: "inc-1" },
        down(3_000),
      ),
    ).toEqual({
      consecutiveFailures: 3,
      firstFailureAt: 1_000,
      transition: { type: "none" },
    });
  });

  it("sucesso com incidente aberto fecha o incidente e zera as falhas", () => {
    expect(
      evaluateIncidentRule(
        { consecutiveFailures: 5, firstFailureAt: 1_000, openIncidentId: "inc-1" },
        up(4_000),
      ),
    ).toEqual({
      consecutiveFailures: 0,
      firstFailureAt: null,
      transition: { type: "resolve", resolvedAt: 4_000, notification: "resolved" },
    });
  });

  it("sucesso após uma falha sem incidente zera as falhas sem gerar alerta", () => {
    expect(
      evaluateIncidentRule(
        { consecutiveFailures: 1, firstFailureAt: 1_000, openIncidentId: null },
        up(2_000),
      ),
    ).toEqual({
      consecutiveFailures: 0,
      firstFailureAt: null,
      transition: { type: "none" },
    });
  });

  it("sucesso zera a sequência quando já havia mais de uma falha sem incidente", () => {
    expect(
      evaluateIncidentRule(
        { consecutiveFailures: 4, firstFailureAt: 1_000, openIncidentId: null },
        up(5_000),
      ),
    ).toEqual({
      consecutiveFailures: 0,
      firstFailureAt: null,
      transition: { type: "none" },
    });
  });

  it("nova falha sem incidente após sequência já existente abre usando a primeira falha", () => {
    expect(
      evaluateIncidentRule(
        { consecutiveFailures: 2, firstFailureAt: 500, openIncidentId: null },
        down(2_500, { httpStatus: null, errorCode: "timeout" }),
      ),
    ).toEqual({
      consecutiveFailures: 3,
      firstFailureAt: 500,
      transition: {
        type: "open",
        startedAt: 500,
        openedAt: 2_500,
        causeCode: "timeout",
        causeHttpStatus: null,
        notification: "opened",
      },
    });
  });

  it("editar a URL com incidente aberto zera falhas mas mantém o incidente até o próximo sucesso", () => {
    const afterEdit = { consecutiveFailures: 0, firstFailureAt: null, openIncidentId: "inc-1" };

    expect(evaluateIncidentRule(afterEdit, down(1_000))).toEqual({
      consecutiveFailures: 1,
      firstFailureAt: 1_000,
      transition: { type: "none" },
    });
    expect(evaluateIncidentRule(afterEdit, up(2_000))).toEqual({
      consecutiveFailures: 0,
      firstFailureAt: null,
      transition: { type: "resolve", resolvedAt: 2_000, notification: "resolved" },
    });
  });
});

interface DiscordRequest {
  url: string;
  method: string;
  redirect: string | undefined;
  body: {
    content: string;
    allowed_mentions: { parse: unknown[] };
  };
}

interface IncidentRow {
  id: string;
  monitor_id: string;
  started_at: number;
  opened_at: number;
  resolved_at: number | null;
  cause_code: string | null;
  cause_http_status: number | null;
}

interface NotificationRow {
  id: string;
  incident_id: string;
  kind: string;
  status: string;
  attempts: number;
  next_attempt_at: number;
  sent_at: number | null;
  last_error_code: string | null;
}

async function setWebhook(monitorId: string): Promise<void> {
  const encrypted = await encryptWebhookUrl(testBindings.WEBHOOK_ENCRYPTION_KEY, WEBHOOK);
  await testDb
    .prepare("UPDATE monitors SET webhook_url_encrypted = ? WHERE id = ?")
    .bind(encrypted, monitorId)
    .run();
}

async function readIncidents(): Promise<IncidentRow[]> {
  const rows = await testDb
    .prepare(
      `SELECT id, monitor_id, started_at, opened_at, resolved_at, cause_code, cause_http_status
       FROM incidents ORDER BY opened_at, id`,
    )
    .all<IncidentRow>();
  return rows.results;
}

async function readNotifications(): Promise<NotificationRow[]> {
  const rows = await testDb
    .prepare(
      `SELECT id, incident_id, kind, status, attempts, next_attempt_at, sent_at, last_error_code
       FROM notifications ORDER BY kind, id`,
    )
    .all<NotificationRow>();
  return rows.results;
}

describe("incidentes e alertas pelo cron", () => {
  it("abre na 2ª falha, alerta uma vez, ignora falhas seguintes e fecha no primeiro sucesso", async () => {
    const user = await insertUser();
    const monitorId = await insertMonitor(testDb, user.id, {
      url: "https://flaky.example.com/",
      nextCheckAt: T0,
      now: T0 - 60_000,
    });
    await setWebhook(monitorId);

    const discordRequests: DiscordRequest[] = [];
    const checkRequests: string[] = [];
    let clock = T0;
    let checkStatus = 503;

    const fetchImpl: FetchLike = async (input, init) => {
      const url = String(input);
      if (url.startsWith("https://discord.com/")) {
        discordRequests.push({
          url,
          method: init?.method ?? "GET",
          redirect: init?.redirect as string | undefined,
          body: JSON.parse(String(init?.body)) as DiscordRequest["body"],
        });
        return new Response(null, { status: 200 });
      }

      checkRequests.push(url);
      return new Response(null, { status: checkStatus });
    };

    const run = (scheduledTime: number, checkedAt: number) => {
      clock = checkedAt;
      return runScheduled({
        db,
        webhookSecret: testBindings.WEBHOOK_ENCRYPTION_KEY,
        scheduledTime,
        fetchImpl,
        clock: () => clock,
      });
    };

    // 1ª falha: apenas guarda a sequência, sem incidente nem alerta.
    const first = await run(T0, T0 + 100);
    expect(first.alerts).toEqual({ due: 0, sent: 0, retried: 0, failed: 0 });
    expect(await readIncidents()).toEqual([]);
    expect(await readNotifications()).toEqual([]);

    // 2ª falha: abre o incidente e entrega o alerta de queda na mesma invocação.
    const t1 = T0 + CHECK_INTERVAL_MS;
    const second = await run(t1, t1 + 200);
    expect(second.checked).toBe(1);
    expect(second.alerts).toEqual({ due: 1, sent: 1, retried: 0, failed: 0 });

    const incidentsAfterOpen = await readIncidents();
    expect(incidentsAfterOpen).toHaveLength(1);
    const incident = incidentsAfterOpen[0];
    expect(incident).toMatchObject({
      monitor_id: monitorId,
      started_at: T0 + 100,
      opened_at: t1 + 200,
      resolved_at: null,
      cause_code: "http_status",
      cause_http_status: 503,
    });

    const notificationsAfterOpen = await readNotifications();
    expect(notificationsAfterOpen).toHaveLength(1);
    expect(notificationsAfterOpen[0]).toMatchObject({
      incident_id: incident?.id,
      kind: "opened",
      status: "sent",
      attempts: 1,
      next_attempt_at: t1 + 200,
      sent_at: t1 + 200,
      last_error_code: null,
    });
    expect(discordRequests).toHaveLength(1);
    expect(discordRequests[0]?.url).toBe(`${WEBHOOK}?wait=true`);
    expect(discordRequests[0]?.method).toBe("POST");
    expect(discordRequests[0]?.redirect).toBe("manual");
    expect(discordRequests[0]?.body.allowed_mentions).toEqual({ parse: [] });
    expect(discordRequests[0]?.body.content).toContain("Queda detectada");
    expect(discordRequests[0]?.body.content).toContain("Monitor 1");
    expect(discordRequests[0]?.body.content).toContain("flaky.example.com");
    expect(discordRequests[0]?.body.content).toContain("resposta HTTP 503");

    // 3ª falha: incidente continua aberto e não há novo alerta.
    const t2 = t1 + CHECK_INTERVAL_MS;
    const third = await run(t2, t2 + 300);
    expect(third.checked).toBe(1);
    expect(third.alerts).toEqual({ due: 0, sent: 0, retried: 0, failed: 0 });
    expect(await readIncidents()).toHaveLength(1);
    expect(await readNotifications()).toHaveLength(1);
    expect(discordRequests).toHaveLength(1);

    const monitorDown = await testDb
      .prepare(
        "SELECT last_status, consecutive_failures, first_failure_at FROM monitors WHERE id = ?",
      )
      .bind(monitorId)
      .first<{ last_status: string; consecutive_failures: number; first_failure_at: number }>();
    expect(monitorDown).toEqual({
      last_status: "down",
      consecutive_failures: 3,
      first_failure_at: T0 + 100,
    });

    // Sucesso: fecha o incidente e entrega o alerta de recuperação.
    const t3 = t2 + CHECK_INTERVAL_MS;
    checkStatus = 200;
    const fourth = await run(t3, t3 + 400);
    expect(fourth.checked).toBe(1);
    expect(fourth.alerts).toEqual({ due: 1, sent: 1, retried: 0, failed: 0 });

    const resolvedIncident = (await readIncidents())[0];
    expect(resolvedIncident).toMatchObject({
      id: incident?.id,
      started_at: T0 + 100,
      opened_at: t1 + 200,
      resolved_at: t3 + 400,
      cause_code: "http_status",
      cause_http_status: 503,
    });

    const finalNotifications = await readNotifications();
    expect(finalNotifications).toHaveLength(2);
    expect(finalNotifications.find((row) => row.kind === "resolved")).toMatchObject({
      incident_id: incident?.id,
      status: "sent",
      attempts: 1,
      sent_at: t3 + 400,
      last_error_code: null,
    });
    expect(discordRequests).toHaveLength(2);
    expect(discordRequests[1]?.body.content).toContain("Recuperação");
    expect(discordRequests[1]?.body.content).toContain("Monitor 1");
    expect(discordRequests[1]?.body.content).toContain("voltou ao ar");

    const monitorUp = await testDb
      .prepare(
        "SELECT last_status, last_http_status, consecutive_failures, first_failure_at FROM monitors WHERE id = ?",
      )
      .bind(monitorId)
      .first<{
        last_status: string;
        last_http_status: number;
        consecutive_failures: number;
        first_failure_at: number | null;
      }>();
    expect(monitorUp).toEqual({
      last_status: "up",
      last_http_status: 200,
      consecutive_failures: 0,
      first_failure_at: null,
    });
    expect(checkRequests).toHaveLength(4);
  });

  it("pausar não fecha incidente aberto; ele só fecha na primeira verificação bem-sucedida após retomar", async () => {
    const user = await insertUser();
    const monitorId = await insertMonitor(testDb, user.id, {
      url: "https://paused-incident.example.com/",
      nextCheckAt: T0,
      now: T0 - 60_000,
    });
    await setWebhook(monitorId);

    let status = 503;
    const fetchImpl: FetchLike = async (input) => {
      if (String(input).startsWith("https://discord.com/")) {
        return new Response(null, { status: 200 });
      }
      return new Response(null, { status });
    };

    // 1ª falha
    await runScheduled({
      db,
      webhookSecret: testBindings.WEBHOOK_ENCRYPTION_KEY,
      scheduledTime: T0,
      fetchImpl,
      clock: () => T0 + 1_000,
    });
    // 2ª falha: abre incidente
    const t1 = T0 + CHECK_INTERVAL_MS;
    await runScheduled({
      db,
      webhookSecret: testBindings.WEBHOOK_ENCRYPTION_KEY,
      scheduledTime: t1,
      fetchImpl,
      clock: () => t1 + 1_000,
    });
    const opened = (await readIncidents())[0];
    expect(opened).toBeDefined();

    // Pausa: nenhuma verificação, incidente continua aberto e nenhum novo alerta.
    await pauseMonitorForUser({ db, userId: user.id, monitorId, now: t1 + 2_000 });
    const t2 = t1 + CHECK_INTERVAL_MS;
    status = 200;
    const pausedRun = await runScheduled({
      db,
      webhookSecret: testBindings.WEBHOOK_ENCRYPTION_KEY,
      scheduledTime: t2,
      fetchImpl,
      clock: () => t2 + 1_000,
    });
    expect(pausedRun.checked).toBe(0);
    expect((await readIncidents())[0]?.resolved_at).toBeNull();
    expect(await readNotifications()).toHaveLength(1);

    // Retoma: a próxima verificação bem-sucedida fecha o incidente.
    await resumeMonitorForUser({ db, userId: user.id, monitorId, now: t2 + 2_000 });
    const t3 = t2 + CHECK_INTERVAL_MS;
    const resumedRun = await runScheduled({
      db,
      webhookSecret: testBindings.WEBHOOK_ENCRYPTION_KEY,
      scheduledTime: t3,
      fetchImpl,
      clock: () => t3 + 1_000,
    });
    expect(resumedRun.checked).toBe(1);
    expect(resumedRun.alerts).toEqual({ due: 1, sent: 1, retried: 0, failed: 0 });
    expect((await readIncidents())[0]?.resolved_at).toBe(t3 + 1_000);
    expect(await readNotifications()).toHaveLength(2);
  });

  it("pausar ou editar a URL durante a verificação que abriria o incidente descarta incidente e alerta", async () => {
    const user = await insertUser();
    const options = { nextCheckAt: T0, now: T0 - 60_000 };
    const pausedId = await insertMonitor(testDb, user.id, {
      ...options,
      url: "https://paused-race.example.com/",
    });
    const editedId = await insertMonitor(testDb, user.id, {
      ...options,
      url: "https://edited-old.example.com/",
      consecutiveFailures: 1,
      firstFailureAt: T0 - CHECK_INTERVAL_MS,
    });
    await setWebhook(pausedId);
    await setWebhook(editedId);
    await testDb
      .prepare("UPDATE monitors SET consecutive_failures = 1, first_failure_at = ? WHERE id = ?")
      .bind(T0 - CHECK_INTERVAL_MS, pausedId)
      .run();

    let mutated = false;
    const fetchImpl: FetchLike = async (input) => {
      if (String(input).startsWith("https://discord.com/")) {
        throw new Error("Nenhum alerta deveria ser enviado");
      }
      if (!mutated) {
        mutated = true;
        await testDb.batch([
          testDb
            .prepare(
              "UPDATE monitors SET is_paused = 1, paused_at = ?, next_check_at = NULL WHERE id = ?",
            )
            .bind(T0 + 500, pausedId),
          testDb
            .prepare(
              `UPDATE monitors
               SET url = 'https://edited-new.example.com/', last_status = 'unknown',
                   last_checked_at = NULL, consecutive_failures = 0, first_failure_at = NULL,
                   next_check_at = ?
               WHERE id = ?`,
            )
            .bind(T0 + 1, editedId),
        ]);
      }
      return new Response(null, { status: 503 });
    };

    const result = await runScheduled({
      db,
      webhookSecret: testBindings.WEBHOOK_ENCRYPTION_KEY,
      scheduledTime: T0,
      fetchImpl,
      clock: () => T0 + 1_000,
    });

    expect(result.due).toBe(2);
    expect(await readIncidents()).toEqual([]);
    expect(await readNotifications()).toEqual([]);
  });

  it("monitor sem webhook registra o incidente e falha a outbox como webhook_missing sem chamar o Discord", async () => {
    const user = await insertUser();
    const monitorId = await insertMonitor(testDb, user.id, {
      url: "https://no-webhook.example.com/",
      nextCheckAt: T0,
      now: T0 - 60_000,
      consecutiveFailures: 1,
      firstFailureAt: T0 - CHECK_INTERVAL_MS,
    });

    const fetchImpl: FetchLike = async () => new Response(null, { status: 503 });
    const result = await runScheduled({
      db,
      webhookSecret: testBindings.WEBHOOK_ENCRYPTION_KEY,
      scheduledTime: T0,
      fetchImpl,
      clock: () => T0 + 500,
    });

    expect(result.alerts).toEqual({ due: 1, sent: 0, retried: 0, failed: 1 });
    const incidents = await readIncidents();
    expect(incidents).toHaveLength(1);
    expect(incidents[0]?.monitor_id).toBe(monitorId);
    const notifications = await readNotifications();
    expect(notifications).toHaveLength(1);
    expect(notifications[0]).toMatchObject({
      kind: "opened",
      status: "failed",
      attempts: 0,
      last_error_code: "webhook_missing",
    });
  });
});
