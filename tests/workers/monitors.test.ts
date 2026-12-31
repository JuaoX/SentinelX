import { describe, expect, it } from "vitest";

import {
  DAY_MS,
  bucket24hStart,
  startOfUtcDay,
  utcDayKey,
} from "@/server/services/monitors/availability";
import {
  createAuthUser,
  insertMonitor,
  insertUser,
  testBindings,
  testDb,
  workerFetch,
  type TestAuth,
} from "./helpers";
import { decryptWebhookUrl } from "@/server/services/monitors/webhook";
import { mapMonitorTriggerError } from "@/server/services/monitors/errors";
import { USER_WRITE_RATE_LIMIT } from "@/shared/constants";
import type {
  MonitorDetailResponse,
  MonitorIncidentsResponse,
  MonitorListResponse,
  MonitorMutationResponse,
} from "@/shared/types";

const WEBHOOK = "https://discord.com/api/webhooks/123456789012345678/TokenSecreto_AbC-123";

async function api(
  auth: TestAuth,
  method: "GET" | "POST" | "PATCH" | "DELETE",
  path: string,
  body?: unknown,
): Promise<Response> {
  const headers: Record<string, string> =
    method === "GET" ? { ...auth.headers } : { ...auth.writeHeaders };
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  return workerFetch(path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function createMonitor(
  auth: TestAuth,
  overrides: { name?: string; url?: string; webhookUrl?: string } = {},
): Promise<MonitorDetailResponse["monitor"]> {
  const response = await api(auth, "POST", "/api/monitors", {
    name: overrides.name ?? "Meu site",
    url: overrides.url ?? "https://example.com",
    ...(overrides.webhookUrl ? { webhookUrl: overrides.webhookUrl } : {}),
  });
  expect(response.status).toBe(201);
  const body = (await response.json()) as MonitorMutationResponse;
  return body.monitor;
}

async function seedCheck(
  monitorId: string,
  options: {
    checkedAt: number;
    status?: "up" | "down";
    httpStatus?: number | null;
    responseTimeMs?: number | null;
    errorCode?: string | null;
  },
): Promise<void> {
  await testDb
    .prepare(
      `INSERT INTO checks (monitor_id, checked_at, status, http_status, response_time_ms, error_code)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      monitorId,
      options.checkedAt,
      options.status ?? "up",
      options.httpStatus === undefined ? 200 : options.httpStatus,
      options.responseTimeMs === undefined ? 100 : options.responseTimeMs,
      options.errorCode ?? null,
    )
    .run();
}

async function seedSummary(
  monitorId: string,
  day: number,
  values: {
    total: number;
    up: number;
    responseTimeSumMs?: number;
    responseTimeCount?: number;
  },
): Promise<void> {
  await testDb
    .prepare(
      `INSERT INTO daily_summaries
         (monitor_id, day, total_checks, up_checks, response_time_sum_ms, response_time_count, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      monitorId,
      utcDayKey(day),
      values.total,
      values.up,
      values.responseTimeSumMs ?? 0,
      values.responseTimeCount ?? 0,
      Date.now(),
    )
    .run();
}

async function seedOpenIncident(
  monitorId: string,
  overrides: Partial<{
    id: string;
    startedAt: number;
    openedAt: number;
    resolvedAt: number | null;
    causeCode: string | null;
    causeHttpStatus: number | null;
  }> = {},
): Promise<string> {
  const now = Date.now();
  const id = overrides.id ?? crypto.randomUUID();
  await testDb
    .prepare(
      `INSERT INTO incidents
         (id, monitor_id, started_at, opened_at, resolved_at, cause_code, cause_http_status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      id,
      monitorId,
      overrides.startedAt ?? now - 60_000,
      overrides.openedAt ?? now - 30_000,
      overrides.resolvedAt === undefined ? null : overrides.resolvedAt,
      overrides.causeCode ?? "http_status",
      overrides.causeHttpStatus === undefined ? 503 : overrides.causeHttpStatus,
      now,
      now,
    )
    .run();
  return id;
}

function errorBody(code: string, message: string) {
  return { error: { code, message } };
}

describe("CRUD de monitores", () => {
  it("cria monitor com slug, URL normalizada e webhook criptografado nunca devolvido", async () => {
    const auth = await createAuthUser();

    const response = await api(auth, "POST", "/api/monitors", {
      name: "  Meu site  ",
      url: "https://Example.com:443/status?aba=1#topo",
      webhookUrl: `  ${WEBHOOK}  `,
    });

    expect(response.status).toBe(201);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = (await response.json()) as MonitorMutationResponse;
    const monitor = body.monitor;

    expect(monitor).toMatchObject({
      name: "Meu site",
      url: "https://example.com/status?aba=1",
      webhook: { hasWebhook: true },
      isPaused: false,
      pausedAt: null,
      lastStatus: "unknown",
      lastHttpStatus: null,
      lastResponseTimeMs: null,
      lastErrorCode: null,
      lastCheckedAt: null,
      consecutiveFailures: 0,
      availability: { day: null, week: null, month: null },
      openIncident: null,
    });
    expect(monitor.slug).toMatch(/^[a-z2-7]{12}$/u);
    expect(monitor.nextCheckAt).toBeGreaterThan(0);
    expect(monitor.createdAt).toBe(monitor.updatedAt);

    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain(WEBHOOK);
    expect(serialized).not.toContain("TokenSecreto");

    const row = await testDb
      .prepare("SELECT webhook_url_encrypted FROM monitors WHERE id = ?")
      .bind(monitor.id)
      .first<{ webhook_url_encrypted: string }>();
    expect(row?.webhook_url_encrypted.startsWith("v1.")).toBe(true);
    expect(row?.webhook_url_encrypted).not.toContain("TokenSecreto");
    await expect(
      decryptWebhookUrl(testBindings.WEBHOOK_ENCRYPTION_KEY, row?.webhook_url_encrypted ?? ""),
    ).resolves.toBe(WEBHOOK);
  });

  it("cria sem webhook e lista apenas os monitores do próprio usuário com disponibilidade 24 h", async () => {
    const auth = await createAuthUser();
    const other = await createAuthUser();
    const monitor = await createMonitor(auth, { name: "Site A", url: "https://a.example.com" });
    await createMonitor(other, { name: "Site B", url: "https://b.example.com" });
    expect(monitor.webhook).toEqual({ hasWebhook: false });

    const now = Date.now();
    await seedCheck(monitor.id, { checkedAt: now - 60_000, status: "up" });
    await seedCheck(monitor.id, { checkedAt: now - 120_000, status: "up" });
    await seedCheck(monitor.id, { checkedAt: now - 180_000, status: "down", httpStatus: 500 });
    // Fora da janela de 24 h: não pode entrar na conta.
    await seedCheck(monitor.id, {
      checkedAt: now - DAY_MS - 60_000,
      status: "down",
      httpStatus: 500,
    });

    const response = await api(auth, "GET", "/api/monitors");
    expect(response.status).toBe(200);
    const body = (await response.json()) as MonitorListResponse;
    expect(body.limits).toEqual({ perUser: 5, globalActive: 30 });
    expect(body.monitors).toHaveLength(1);
    expect(body.monitors[0]).toMatchObject({
      id: monitor.id,
      name: "Site A",
      url: "https://a.example.com/",
      slug: monitor.slug,
      isPaused: false,
      lastStatus: "unknown",
      lastCheckedAt: null,
    });
    expect(body.monitors[0]?.availability24h).toBeCloseTo(2 / 3, 6);

    const otherList = await api(other, "GET", "/api/monitors");
    const otherBody = (await otherList.json()) as MonitorListResponse;
    expect(otherBody.monitors.map((item) => item.name)).toEqual(["Site B"]);
    expect(otherBody.monitors[0]?.availability24h).toBeNull();
  });

  it("valida entradas e devolve fieldErrors sem criar monitor", async () => {
    const auth = await createAuthUser();

    const cases: Array<[unknown, string]> = [
      [{ url: "https://example.com" }, "name"],
      [{ name: "   ", url: "https://example.com" }, "name"],
      [{ name: "x".repeat(81), url: "https://example.com" }, "name"],
      [{ name: "Site" }, "url"],
      [{ name: "Site", url: "http://localhost" }, "url"],
      [{ name: "Site", url: "https://127.0.0.1" }, "url"],
      [{ name: "Site", url: "ftp://example.com" }, "url"],
      [{ name: "Site", url: "https://example.com:8443" }, "url"],
      [
        { name: "Site", url: "https://example.com", webhookUrl: "https://evil.example/hook" },
        "webhookUrl",
      ],
      [
        { name: "Site", url: "https://example.com", webhookUrl: `${WEBHOOK}?wait=true` },
        "webhookUrl",
      ],
      [{ name: "Site", url: "https://example.com", webhookUrl: "" }, "webhookUrl"],
    ];

    for (const [body, field] of cases) {
      const response = await api(auth, "POST", "/api/monitors", body);
      const payload = (await response.json()) as {
        error: { code: string; message: string; fieldErrors?: Record<string, string[]> };
      };
      expect(response.status, `${JSON.stringify(body)} -> ${JSON.stringify(payload)}`).toBe(422);
      expect(payload.error.code).toBe("validation_error");
      expect(payload.error.message).toBe("Verifique os campos destacados.");
      expect(payload.error.fieldErrors?.[field]?.length).toBeGreaterThan(0);
    }

    const malformed = await workerFetch("/api/monitors", {
      method: "POST",
      headers: { ...auth.writeHeaders, "Content-Type": "application/json" },
      body: "{não é json",
    });
    expect(malformed.status).toBe(400);
    await expect(malformed.json()).resolves.toEqual({
      error: { code: "bad_request", message: "Envie um corpo JSON válido." },
    });

    const count = await testDb
      .prepare("SELECT COUNT(*) AS total FROM monitors")
      .first<{ total: number }>();
    expect(count?.total).toBe(0);
  });

  it("obtém detalhe com série por período e rejeita range inválido", async () => {
    const auth = await createAuthUser();
    const monitor = await createMonitor(auth);
    const now = Date.now();
    const bucket = bucket24hStart(now);
    const first = Math.min(now, bucket + 1000);
    const second = Math.min(now, bucket + 2000);

    await seedCheck(monitor.id, { checkedAt: first, responseTimeMs: 100 });
    await seedCheck(monitor.id, { checkedAt: second, responseTimeMs: 300 });
    await seedCheck(monitor.id, {
      checkedAt: Math.max(0, now - 60_000),
      status: "down",
      httpStatus: 500,
      responseTimeMs: null,
    });
    await seedCheck(monitor.id, {
      checkedAt: Math.max(0, now - 26 * 60 * 60 * 1000),
      responseTimeMs: 999,
    });

    const defaults = await api(auth, "GET", `/api/monitors/${monitor.id}`);
    expect(defaults.status).toBe(200);
    const body = (await defaults.json()) as MonitorDetailResponse;
    expect(body.monitor.availability.day).toBeCloseTo(2 / 3, 6);
    expect(body.monitor.availability.week).toBeNull();
    expect(body.series.range).toBe("24h");
    expect(body.series.points).toHaveLength(48);
    expect(body.series.points.at(-1)).toEqual({ at: bucket, avgResponseTimeMs: 200 });

    const weekly = await api(auth, "GET", `/api/monitors/${monitor.id}?range=7d`);
    expect(weekly.status).toBe(200);
    const weeklyBody = (await weekly.json()) as MonitorDetailResponse;
    expect(weeklyBody.series.range).toBe("7d");
    expect(weeklyBody.series.points).toHaveLength(7);
    expect(weeklyBody.series.points.at(-1)).toEqual({
      at: startOfUtcDay(now),
      avgResponseTimeMs: null,
    });

    const monthly = await api(auth, "GET", `/api/monitors/${monitor.id}?range=30d`);
    const monthlyBody = (await monthly.json()) as MonitorDetailResponse;
    expect(monthlyBody.series.points).toHaveLength(30);

    const invalid = await api(auth, "GET", `/api/monitors/${monitor.id}?range=1y`);
    expect(invalid.status).toBe(422);
    await expect(invalid.json()).resolves.toMatchObject({
      error: { code: "validation_error", fieldErrors: { range: [expect.any(String)] } },
    });
  });

  it("calcula disponibilidade 24 h, 7 d e 30 d com as janelas corretas", async () => {
    const auth = await createAuthUser();
    const monitor = await createMonitor(auth);
    const now = Date.now();

    // 24 h: 1 de 4 no ar.
    await seedCheck(monitor.id, { checkedAt: now - 1000, status: "up" });
    for (let index = 1; index <= 3; index += 1) {
      await seedCheck(monitor.id, { checkedAt: now - 1000 - index * 1000, status: "down" });
    }

    // Resumos diários: hoje 3/4, há 3 dias 2/2, há 6 dias 0/1, há 7 dias 1/1 (fora de 7 d).
    const today = startOfUtcDay(now);
    await seedSummary(monitor.id, today, {
      total: 4,
      up: 3,
      responseTimeSumMs: 1000,
      responseTimeCount: 4,
    });
    await seedSummary(monitor.id, today - 3 * DAY_MS, {
      total: 2,
      up: 2,
      responseTimeSumMs: 600,
      responseTimeCount: 2,
    });
    await seedSummary(monitor.id, today - 6 * DAY_MS, {
      total: 1,
      up: 0,
    });
    await seedSummary(monitor.id, today - 7 * DAY_MS, { total: 1, up: 1 });
    await seedSummary(monitor.id, today - 29 * DAY_MS, { total: 2, up: 2 });
    await seedSummary(monitor.id, today - 30 * DAY_MS, { total: 5, up: 5 });

    const response = await api(auth, "GET", `/api/monitors/${monitor.id}?range=7d`);
    const body = (await response.json()) as MonitorDetailResponse;

    expect(body.monitor.availability.day).toBeCloseTo(1 / 4, 6);
    // 7 d: (3 + 2 + 0) / (4 + 2 + 1) = 5/7.
    expect(body.monitor.availability.week).toBeCloseTo(5 / 7, 6);
    // 30 d: (3 + 2 + 0 + 1 + 2) / (4 + 2 + 1 + 1 + 2) = 8/10.
    expect(body.monitor.availability.month).toBeCloseTo(8 / 10, 6);

    expect(body.series.points.map((point) => point.avgResponseTimeMs)).toEqual([
      null,
      null,
      null,
      300,
      null,
      null,
      250,
    ]);
    expect(body.series.points.at(-1)?.at).toBe(today);
    expect(body.series.points[0]?.at).toBe(today - 6 * DAY_MS);
  });

  it("edita nome, URL e webhook com as regras de preservação e reset de estado", async () => {
    const auth = await createAuthUser();
    const monitor = await createMonitor(auth, { webhookUrl: WEBHOOK });
    const now = Date.now();
    const incidentId = await seedOpenIncident(monitor.id);

    await testDb
      .prepare(
        `UPDATE monitors SET last_status = 'down', last_http_status = 503, last_response_time_ms = 50,
           last_error_code = 'http_status', last_checked_at = ?, consecutive_failures = 2,
           first_failure_at = ?, next_check_at = ?
         WHERE id = ?`,
      )
      .bind(now - 1000, now - 120_000, now - 500, monitor.id)
      .run();

    // Nome apenas: não mexe em estado, URL nem webhook.
    const renamed = await api(auth, "PATCH", `/api/monitors/${monitor.id}`, {
      name: "  Novo nome  ",
    });
    expect(renamed.status).toBe(200);
    const renamedBody = (await renamed.json()) as MonitorMutationResponse;
    expect(renamedBody.monitor).toMatchObject({
      name: "Novo nome",
      url: monitor.url,
      lastStatus: "down",
      lastHttpStatus: 503,
      consecutiveFailures: 2,
      webhook: { hasWebhook: true },
    });
    expect(renamedBody.monitor.openIncident?.id).toBe(incidentId);
    expect(JSON.stringify(renamedBody)).not.toContain("TokenSecreto");

    // URL nova: normaliza, zera falhas/status e reagenda, mas preserva incidente aberto e webhook.
    const changed = await api(auth, "PATCH", `/api/monitors/${monitor.id}`, {
      url: "https://Novo.Example.com/rota#hash",
    });
    expect(changed.status).toBe(200);
    const changedBody = (await changed.json()) as MonitorMutationResponse;
    expect(changedBody.monitor).toMatchObject({
      name: "Novo nome",
      url: "https://novo.example.com/rota",
      lastStatus: "unknown",
      lastHttpStatus: null,
      lastResponseTimeMs: null,
      lastErrorCode: null,
      lastCheckedAt: null,
      consecutiveFailures: 0,
      webhook: { hasWebhook: true },
    });
    expect(changedBody.monitor.nextCheckAt).toBeGreaterThan(0);
    expect(changedBody.monitor.openIncident?.id).toBe(incidentId);

    const row = await testDb
      .prepare("SELECT first_failure_at, webhook_url_encrypted FROM monitors WHERE id = ?")
      .bind(monitor.id)
      .first<{ first_failure_at: number | null; webhook_url_encrypted: string | null }>();
    expect(row?.first_failure_at).toBeNull();
    expect(row?.webhook_url_encrypted).toContain("v1.");

    // Webhook null remove.
    const removed = await api(auth, "PATCH", `/api/monitors/${monitor.id}`, {
      webhookUrl: null,
    });
    expect(removed.status).toBe(200);
    const removedBody = (await removed.json()) as MonitorMutationResponse;
    expect(removedBody.monitor.webhook).toEqual({ hasWebhook: false });
    const removedRow = await testDb
      .prepare("SELECT webhook_url_encrypted FROM monitors WHERE id = ?")
      .bind(monitor.id)
      .first<{ webhook_url_encrypted: string | null }>();
    expect(removedRow?.webhook_url_encrypted).toBeNull();

    // Webhook string substitui pelo novo valor.
    const newWebhook = "https://discord.com/api/webhooks/999888777/NovoToken_xyz";
    const replaced = await api(auth, "PATCH", `/api/monitors/${monitor.id}`, {
      webhookUrl: newWebhook,
    });
    expect(replaced.status).toBe(200);
    const replacedBody = (await replaced.json()) as MonitorMutationResponse;
    expect(replacedBody.monitor.webhook).toEqual({ hasWebhook: true });
    expect(JSON.stringify(replacedBody)).not.toContain("NovoToken");
    const replacedRow = await testDb
      .prepare("SELECT webhook_url_encrypted FROM monitors WHERE id = ?")
      .bind(monitor.id)
      .first<{ webhook_url_encrypted: string }>();
    await expect(
      decryptWebhookUrl(
        testBindings.WEBHOOK_ENCRYPTION_KEY,
        replacedRow?.webhook_url_encrypted ?? "",
      ),
    ).resolves.toBe(newWebhook);
  });

  it("rejeita PATCH vazio, campos inválidos e campos desconhecidos", async () => {
    const auth = await createAuthUser();
    const monitor = await createMonitor(auth);

    const empty = await api(auth, "PATCH", `/api/monitors/${monitor.id}`, {});
    expect(empty.status).toBe(422);
    await expect(empty.json()).resolves.toMatchObject({
      error: {
        code: "validation_error",
        fieldErrors: { _form: ["Informe ao menos um campo para alterar."] },
      },
    });

    const unknown = await api(auth, "PATCH", `/api/monitors/${monitor.id}`, { foo: "bar" });
    expect(unknown.status).toBe(422);

    const invalidUrl = await api(auth, "PATCH", `/api/monitors/${monitor.id}`, {
      url: "https://localhost",
    });
    expect(invalidUrl.status).toBe(422);
    await expect(invalidUrl.json()).resolves.toMatchObject({
      error: { code: "validation_error", fieldErrors: { url: [expect.any(String)] } },
    });

    const invalidWebhook = await api(auth, "PATCH", `/api/monitors/${monitor.id}`, {
      webhookUrl: "https://example.com/api/webhooks/1/2",
    });
    expect(invalidWebhook.status).toBe(422);
    await expect(invalidWebhook.json()).resolves.toMatchObject({
      error: {
        code: "validation_error",
        fieldErrors: { webhookUrl: [expect.any(String)] },
      },
    });

    const unchanged = await api(auth, "GET", `/api/monitors/${monitor.id}`);
    const body = (await unchanged.json()) as MonitorDetailResponse;
    expect(body.monitor).toMatchObject({
      name: monitor.name,
      url: monitor.url,
      webhook: { hasWebhook: false },
    });
  });
});

describe("pausa, retomada e exclusão", () => {
  it("pausa sem fechar incidente, mantém a pausa idempotente e retoma agendando verificação", async () => {
    const auth = await createAuthUser();
    const monitor = await createMonitor(auth);
    const incidentId = await seedOpenIncident(monitor.id);

    const beforePause = Date.now();
    const paused = await api(auth, "POST", `/api/monitors/${monitor.id}/pause`);
    expect(paused.status).toBe(200);
    const pausedBody = (await paused.json()) as MonitorMutationResponse;
    expect(pausedBody.monitor).toMatchObject({
      isPaused: true,
      nextCheckAt: null,
      webhook: { hasWebhook: false },
    });
    expect(pausedBody.monitor.pausedAt).toBeGreaterThanOrEqual(beforePause);
    expect(pausedBody.monitor.openIncident?.id).toBe(incidentId);

    const pausedRow = await testDb
      .prepare("SELECT is_paused, paused_at, next_check_at FROM monitors WHERE id = ?")
      .bind(monitor.id)
      .first<{ is_paused: number; paused_at: number; next_check_at: number | null }>();
    expect(pausedRow?.is_paused).toBe(1);
    expect(pausedRow?.next_check_at).toBeNull();

    // Pausar de novo não muda o início da pausa.
    const pausedAgain = await api(auth, "POST", `/api/monitors/${monitor.id}/pause`);
    expect(pausedAgain.status).toBe(200);
    const pausedAgainBody = (await pausedAgain.json()) as MonitorMutationResponse;
    expect(pausedAgainBody.monitor.pausedAt).toBe(pausedBody.monitor.pausedAt);

    const resumedAt = Date.now();
    const resumed = await api(auth, "POST", `/api/monitors/${monitor.id}/resume`);
    expect(resumed.status).toBe(200);
    const resumedBody = (await resumed.json()) as MonitorMutationResponse;
    expect(resumedBody.monitor).toMatchObject({
      isPaused: false,
      pausedAt: null,
    });
    expect(resumedBody.monitor.nextCheckAt).toBeGreaterThanOrEqual(resumedAt);
    // O incidente segue aberto até a primeira verificação bem-sucedida depois de retomar.
    expect(resumedBody.monitor.openIncident?.id).toBe(incidentId);

    const resumedAgain = await api(auth, "POST", `/api/monitors/${monitor.id}/resume`);
    expect(resumedAgain.status).toBe(200);
    const resumedAgainBody = (await resumedAgain.json()) as MonitorMutationResponse;
    expect(resumedAgainBody.monitor.isPaused).toBe(false);
    expect(resumedAgainBody.monitor.nextCheckAt).toBe(resumedBody.monitor.nextCheckAt);
  });

  it("exclui o monitor e os dados dependentes em cascata", async () => {
    const auth = await createAuthUser();
    const monitor = await createMonitor(auth);
    const now = Date.now();
    await seedCheck(monitor.id, { checkedAt: now });
    await seedSummary(monitor.id, startOfUtcDay(now), { total: 1, up: 1 });
    await seedOpenIncident(monitor.id);

    const deleted = await api(auth, "DELETE", `/api/monitors/${monitor.id}`);
    expect(deleted.status).toBe(204);
    expect(await deleted.text()).toBe("");

    const detail = await api(auth, "GET", `/api/monitors/${monitor.id}`);
    expect(detail.status).toBe(404);

    const counts = await testDb
      .prepare(
        `SELECT
           (SELECT COUNT(*) FROM monitors) AS monitors,
           (SELECT COUNT(*) FROM checks) AS checks,
           (SELECT COUNT(*) FROM daily_summaries) AS summaries,
           (SELECT COUNT(*) FROM incidents) AS incidents`,
      )
      .first<{ monitors: number; checks: number; summaries: number; incidents: number }>();
    expect(counts).toEqual({ monitors: 0, checks: 0, summaries: 0, incidents: 0 });
  });

  it("lista incidentes do mais recente para o mais antigo, limitado a 50", async () => {
    const auth = await createAuthUser();
    const monitor = await createMonitor(auth);
    const now = Date.now();
    const statements = [];
    for (let index = 0; index < 52; index += 1) {
      const startedAt = now - (52 - index) * 60_000;
      statements.push(
        testDb
          .prepare(
            `INSERT INTO incidents
               (id, monitor_id, started_at, opened_at, resolved_at, cause_code, cause_http_status, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, 'timeout', NULL, ?, ?)`,
          )
          .bind(
            crypto.randomUUID(),
            monitor.id,
            startedAt,
            startedAt + 1000,
            index === 51 ? null : startedAt + 5000,
            now,
            now,
          ),
      );
    }
    await testDb.batch(statements);

    const response = await api(auth, "GET", `/api/monitors/${monitor.id}/incidents`);
    expect(response.status).toBe(200);
    const body = (await response.json()) as MonitorIncidentsResponse;
    expect(body.incidents).toHaveLength(50);
    const startedAtValues = body.incidents.map((incident) => incident.startedAt);
    expect(startedAtValues).toEqual([...startedAtValues].sort((a, b) => b - a));
    expect(body.incidents[0]).toMatchObject({
      startedAt: now - 60_000,
      openedAt: now - 59_000,
      resolvedAt: null,
      causeCode: "timeout",
      causeHttpStatus: null,
    });
    expect(body.incidents[0]?.id).toBeTruthy();
  });

  it("responde 404 para monitor inexistente em todas as rotas por id", async () => {
    const auth = await createAuthUser();
    const id = crypto.randomUUID();
    const requests: Array<[string, string, unknown?]> = [
      ["GET", `/api/monitors/${id}`],
      ["PATCH", `/api/monitors/${id}`, { name: "x" }],
      ["DELETE", `/api/monitors/${id}`],
      ["POST", `/api/monitors/${id}/pause`],
      ["POST", `/api/monitors/${id}/resume`],
      ["GET", `/api/monitors/${id}/incidents`],
    ];

    for (const [method, path, body] of requests) {
      const response = await api(auth, method as "GET" | "POST" | "PATCH" | "DELETE", path, body);
      expect(response.status, `${method} ${path}`).toBe(404);
      await expect(response.json()).resolves.toEqual({
        error: { code: "not_found", message: "Monitor não encontrado." },
      });
    }
  });
});

describe("autorização entre usuários", () => {
  it("isola todos os dados: outro usuário recebe 404 em cada rota e nada é alterado", async () => {
    const owner = await createAuthUser();
    const intruder = await createAuthUser();
    const monitor = await createMonitor(owner, {
      name: "Do dono",
      url: "https://dono.example.com",
      webhookUrl: WEBHOOK,
    });
    const now = Date.now();
    await seedCheck(monitor.id, { checkedAt: now, status: "up" });
    await seedOpenIncident(monitor.id);

    const requests: Array<[string, string, unknown?]> = [
      ["GET", `/api/monitors/${monitor.id}`],
      ["GET", `/api/monitors/${monitor.id}?range=30d`],
      [
        "PATCH",
        `/api/monitors/${monitor.id}`,
        { name: "Invadido", url: "https://evil.example.com" },
      ],
      ["DELETE", `/api/monitors/${monitor.id}`],
      ["POST", `/api/monitors/${monitor.id}/pause`],
      ["POST", `/api/monitors/${monitor.id}/resume`],
      ["GET", `/api/monitors/${monitor.id}/incidents`],
    ];

    for (const [method, path, body] of requests) {
      const response = await api(
        intruder,
        method as "GET" | "POST" | "PATCH" | "DELETE",
        path,
        body,
      );
      expect(response.status, `${method} ${path}`).toBe(404);
      await expect(response.json()).resolves.toEqual({
        error: { code: "not_found", message: "Monitor não encontrado." },
      });
    }

    const intruderList = await api(intruder, "GET", "/api/monitors");
    await expect(intruderList.json()).resolves.toEqual({
      monitors: [],
      limits: { perUser: 5, globalActive: 30 },
    });

    const row = await testDb
      .prepare("SELECT name, url, is_paused, webhook_url_encrypted FROM monitors WHERE id = ?")
      .bind(monitor.id)
      .first<{
        name: string;
        url: string;
        is_paused: number;
        webhook_url_encrypted: string | null;
      }>();
    expect(row).toMatchObject({
      name: "Do dono",
      url: "https://dono.example.com/",
      is_paused: 0,
    });
    expect(row?.webhook_url_encrypted).toContain("v1.");

    // O dono continua acessando normalmente.
    const ownerDetail = await api(owner, "GET", `/api/monitors/${monitor.id}`);
    expect(ownerDetail.status).toBe(200);
  });
});

describe("limites, CSRF e rate limit", () => {
  it("bloqueia o 6º monitor do usuário com 409 e mensagem amigável", async () => {
    const auth = await createAuthUser();
    const created: string[] = [];
    for (let index = 1; index <= 5; index += 1) {
      const monitor = await createMonitor(auth, {
        name: `Monitor ${index}`,
        url: `https://site-${index}.example.com`,
      });
      created.push(monitor.id);
    }

    const response = await api(auth, "POST", "/api/monitors", {
      name: "Sexto",
      url: "https://sexto.example.com",
    });
    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual(
      errorBody(
        "monitor_limit_reached",
        "Você já usa os 5 monitores do plano gratuito. Exclua um monitor para criar outro.",
      ),
    );

    // Pausar não libera o limite por usuário.
    const paused = await api(auth, "POST", `/api/monitors/${created[0] ?? ""}/pause`);
    expect(paused.status).toBe(200);
    const afterPause = await api(auth, "POST", "/api/monitors", {
      name: "Sexto depois de pausar",
      url: "https://sexto.example.com",
    });
    expect(afterPause.status).toBe(409);
  });

  it("bloqueia criação e retomada quando já existem 30 monitores ativos", async () => {
    for (let index = 0; index < 6; index += 1) {
      const owner = await insertUser();
      for (let monitorIndex = 0; monitorIndex < 5; monitorIndex += 1) {
        await insertMonitor(testDb, owner.id);
      }
    }

    const newUser = await createAuthUser();
    const blockedCreate = await api(newUser, "POST", "/api/monitors", {
      name: "Sem vaga",
      url: "https://sem-vaga.example.com",
    });
    expect(blockedCreate.status).toBe(409);
    await expect(blockedCreate.json()).resolves.toEqual(
      errorBody(
        "global_monitor_limit_reached",
        "O limite de 30 monitores ativos foi atingido. Tente novamente mais tarde.",
      ),
    );

    const pausedId = await insertMonitor(testDb, newUser.user.id, { paused: true });
    const blockedResume = await api(newUser, "POST", `/api/monitors/${pausedId}/resume`);
    expect(blockedResume.status).toBe(409);
    await expect(blockedResume.json()).resolves.toEqual(
      errorBody(
        "global_active_monitor_limit_reached",
        "O limite de 30 monitores ativos foi atingido. Pause outro monitor antes de retomar este.",
      ),
    );

    const stillPaused = await testDb
      .prepare("SELECT is_paused FROM monitors WHERE id = ?")
      .bind(pausedId)
      .first<{ is_paused: number }>();
    expect(stillPaused?.is_paused).toBe(1);

    // Pausar um ativo libera uma vaga e a retomada passa a funcionar.
    const activeRow = await testDb
      .prepare("SELECT id FROM monitors WHERE is_paused = 0 LIMIT 1")
      .first<{ id: string }>();
    expect(activeRow).toBeTruthy();
    await testDb
      .prepare(
        "UPDATE monitors SET is_paused = 1, paused_at = ?, next_check_at = NULL WHERE id = ?",
      )
      .bind(Date.now(), activeRow?.id)
      .run();

    const allowedResume = await api(newUser, "POST", `/api/monitors/${pausedId}/resume`);
    expect(allowedResume.status).toBe(200);
    const resumedBody = (await allowedResume.json()) as MonitorMutationResponse;
    expect(resumedBody.monitor.isPaused).toBe(false);
    expect(resumedBody.monitor.nextCheckAt).toBeGreaterThan(0);

    // O trigger do D1 também precisa mapear para o código público (proteção em corrida).
    expect(mapMonitorTriggerError(new Error("monitor_limit_reached"))).toMatchObject({
      status: 409,
      code: "monitor_limit_reached",
    });
    expect(mapMonitorTriggerError(new Error("global_monitor_limit_reached"))).toMatchObject({
      status: 409,
      code: "global_monitor_limit_reached",
    });
    expect(mapMonitorTriggerError(new Error("global_active_monitor_limit_reached"))).toMatchObject({
      status: 409,
      code: "global_active_monitor_limit_reached",
    });
    expect(mapMonitorTriggerError(new Error("outro erro"))).toBeNull();
  });

  it("exige sessão, Origin e token CSRF em todas as rotas de escrita", async () => {
    const auth = await createAuthUser();
    const monitor = await createMonitor(auth);

    const noSession = await workerFetch("/api/monitors", {
      method: "POST",
      headers: { Origin: auth.writeHeaders.Origin ?? "", "Content-Type": "application/json" },
      body: JSON.stringify({ name: "x", url: "https://example.com" }),
    });
    expect(noSession.status).toBe(401);

    const noOrigin = await workerFetch("/api/monitors", {
      method: "POST",
      headers: { Cookie: auth.headers.Cookie ?? "", "Content-Type": "application/json" },
      body: JSON.stringify({ name: "x", url: "https://example.com" }),
    });
    expect(noOrigin.status).toBe(403);
    await expect(noOrigin.json()).resolves.toMatchObject({
      error: { code: "origin_not_allowed" },
    });

    const wrongToken = await workerFetch(`/api/monitors/${monitor.id}/pause`, {
      method: "POST",
      headers: { ...auth.writeHeaders, "X-CSRF-Token": "errado" },
    });
    expect(wrongToken.status).toBe(403);
    await expect(wrongToken.json()).resolves.toMatchObject({ error: { code: "csrf_failed" } });

    const deleteWithoutCsrf = await workerFetch(`/api/monitors/${monitor.id}`, {
      method: "DELETE",
      headers: { Cookie: auth.headers.Cookie ?? "", Origin: auth.writeHeaders.Origin ?? "" },
    });
    expect(deleteWithoutCsrf.status).toBe(403);

    const count = await testDb
      .prepare("SELECT COUNT(*) AS total FROM monitors")
      .first<{ total: number }>();
    expect(count?.total).toBe(1);
  });

  it("limita escritas a 60 por minuto por usuário e isola o contador entre usuários", async () => {
    const auth = await createAuthUser();
    const other = await createAuthUser();
    const monitorId = await insertMonitor(testDb, auth.user.id);

    for (let index = 1; index <= USER_WRITE_RATE_LIMIT; index += 1) {
      const response = await api(auth, "PATCH", `/api/monitors/${monitorId}`, {
        name: `Nome ${index}`,
      });
      expect(response.status, `escrita ${index}`).toBe(200);
    }

    const blocked = await api(auth, "PATCH", `/api/monitors/${monitorId}`, { name: "Bloqueado" });
    expect(blocked.status).toBe(429);
    const retryAfter = Number(blocked.headers.get("retry-after"));
    expect(Number.isInteger(retryAfter)).toBe(true);
    expect(retryAfter).toBeGreaterThan(0);
    expect(retryAfter).toBeLessThanOrEqual(60);
    await expect(blocked.json()).resolves.toEqual({
      error: {
        code: "rate_limited",
        message: "Muitas ações em pouco tempo. Aguarde alguns segundos e tente novamente.",
      },
    });

    // Leitura continua liberada; outro usuário não é afetado.
    const read = await api(auth, "GET", `/api/monitors/${monitorId}`);
    expect(read.status).toBe(200);
    const otherCreate = await api(other, "POST", "/api/monitors", {
      name: "Outro",
      url: "https://outro.example.com",
    });
    expect(otherCreate.status).toBe(201);

    const row = await testDb
      .prepare("SELECT key, count FROM rate_limits WHERE key = ?")
      .bind(`user-write:${auth.user.id}`)
      .first<{ key: string; count: number }>();
    expect(row?.count).toBe(USER_WRITE_RATE_LIMIT + 1);
  });
});
