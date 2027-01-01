import { describe, expect, it } from "vitest";

import { createDb } from "@/server/db/client";
import { FetchTimeoutError, type FetchLike } from "@/server/lib/fetch";
import {
  deliverPendingNotifications,
  SELECT_PENDING_NOTIFICATIONS_SQL,
} from "@/server/services/alerts/delivery";
import {
  alertBackoffMs,
  classifyDiscordResponse,
  nextAlertDelayMs,
  parseRetryAfterMs,
} from "@/server/services/alerts/retry";
import { encryptWebhookUrl } from "@/server/services/monitors/webhook";

import { insertMonitor, insertUser, testBindings, testDb } from "./helpers";

const db = createDb(testDb);
const WEBHOOK = "https://discord.com/api/webhooks/123456789012345678/TokenSecreto_AbC-123";
const SECRET = testBindings.WEBHOOK_ENCRYPTION_KEY;

describe("regras puras de retentativa dos alertas", () => {
  it("aplica o backoff de 1, 5, 15 e 60 minutos e encerra após a 5ª tentativa", () => {
    expect(alertBackoffMs(0)).toBeNull();
    expect(alertBackoffMs(1)).toBe(60_000);
    expect(alertBackoffMs(2)).toBe(5 * 60_000);
    expect(alertBackoffMs(3)).toBe(15 * 60_000);
    expect(alertBackoffMs(4)).toBe(60 * 60_000);
    expect(alertBackoffMs(5)).toBeNull();
    expect(alertBackoffMs(6)).toBeNull();
  });

  it("interpreta Retry-After em segundos (inclusive decimais) e em data HTTP", () => {
    const now = Date.UTC(2027, 0, 10, 12, 0, 0);
    expect(parseRetryAfterMs("2", now)).toBe(2_000);
    expect(parseRetryAfterMs("1.5", now)).toBe(1_500);
    expect(parseRetryAfterMs(" 0 ", now)).toBe(0);
    expect(parseRetryAfterMs(new Date(now + 5_000).toUTCString(), now)).toBe(5_000);
    expect(parseRetryAfterMs(new Date(now - 5_000).toUTCString(), now)).toBe(0);
    expect(parseRetryAfterMs("amanhã", now)).toBeNull();
    expect(parseRetryAfterMs("", now)).toBeNull();
    expect(parseRetryAfterMs(null, now)).toBeNull();
  });

  it("usa o maior valor entre backoff e Retry-After e não estende após a 5ª tentativa", () => {
    expect(nextAlertDelayMs(1, null)).toBe(60_000);
    expect(nextAlertDelayMs(2, 600_000)).toBe(600_000);
    expect(nextAlertDelayMs(4, 2_000)).toBe(60 * 60_000);
    expect(nextAlertDelayMs(5, 600_000)).toBeNull();
  });

  it("classifica respostas do Discord sem seguir redirecionamentos", () => {
    expect(classifyDiscordResponse(200, null, 0)).toEqual({ type: "sent" });
    expect(classifyDiscordResponse(204, null, 0)).toEqual({ type: "sent" });
    expect(classifyDiscordResponse(429, "600", 0)).toEqual({
      type: "retry",
      errorCode: "http_429",
      retryAfterMs: 600_000,
    });
    expect(classifyDiscordResponse(500, null, 0)).toEqual({
      type: "retry",
      errorCode: "http_500",
      retryAfterMs: null,
    });
    for (const status of [302, 400, 401, 403, 404]) {
      expect(classifyDiscordResponse(status, null, 0)).toEqual({
        type: "failed",
        errorCode: `http_${status}`,
      });
    }
  });
});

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

interface SeedAlertOptions {
  webhook?: "valid" | "missing" | "invalid";
  nextAttemptAt?: number;
  kind?: "opened" | "resolved";
  monitorName?: string;
}

async function seedAlert(options: SeedAlertOptions = {}): Promise<{
  monitorId: string;
  incidentId: string;
  notificationId: string;
}> {
  const user = await insertUser();
  const monitorId = await insertMonitor(testDb, user.id, {
    url: "https://alert.example.com/",
    now: options.nextAttemptAt ?? 1_000_000,
  });
  const webhook = options.webhook ?? "valid";
  if (webhook === "valid") {
    const encrypted = await encryptWebhookUrl(SECRET, WEBHOOK);
    await testDb
      .prepare("UPDATE monitors SET webhook_url_encrypted = ? WHERE id = ?")
      .bind(encrypted, monitorId)
      .run();
  } else if (webhook === "invalid") {
    await testDb
      .prepare("UPDATE monitors SET webhook_url_encrypted = ? WHERE id = ?")
      .bind("v1.invalido.invalido", monitorId)
      .run();
  }

  const now = options.nextAttemptAt ?? 1_000_000;
  const incidentId = crypto.randomUUID();
  await testDb
    .prepare(
      `INSERT INTO incidents
         (id, monitor_id, started_at, opened_at, resolved_at, cause_code, cause_http_status, created_at, updated_at)
       VALUES (?, ?, ?, ?, NULL, 'http_status', 503, ?, ?)`,
    )
    .bind(incidentId, monitorId, now - 60_000, now - 30_000, now, now)
    .run();

  const kind = options.kind ?? "opened";
  const notificationId = crypto.randomUUID();
  await testDb
    .prepare(
      `INSERT INTO notifications
         (id, incident_id, kind, status, attempts, next_attempt_at, sent_at, last_error_code, created_at, updated_at)
       VALUES (?, ?, ?, 'pending', 0, ?, NULL, NULL, ?, ?)`,
    )
    .bind(notificationId, incidentId, kind, now, now, now)
    .run();

  return { monitorId, incidentId, notificationId };
}

async function readNotification(id: string): Promise<NotificationRow | null> {
  return testDb
    .prepare(
      `SELECT id, incident_id, kind, status, attempts, next_attempt_at, sent_at, last_error_code
       FROM notifications WHERE id = ?`,
    )
    .bind(id)
    .first<NotificationRow>();
}

describe("entrega da outbox de alertas", () => {
  it("envia com ?wait=true, sem menções, e trata 500 → 429 com Retry-After → 404 definitivo", async () => {
    const seeded = await seedAlert();
    const now = 1_000_000;
    const requests: Array<{ url: string; init: RequestInit | undefined }> = [];
    const responses = [
      new Response("erro interno", { status: 500 }),
      new Response("limitado", { status: 429, headers: { "Retry-After": "600" } }),
      new Response("não existe", { status: 404 }),
    ];
    const fetchImpl: FetchLike = async (input, init) => {
      requests.push({ url: String(input), init });
      const response = responses.shift();
      if (!response) {
        throw new Error("Requisição inesperada ao Discord");
      }
      return response;
    };

    const first = await deliverPendingNotifications({
      db,
      webhookSecret: SECRET,
      now,
      fetchImpl,
    });
    expect(first).toEqual({ due: 1, sent: 0, retried: 1, failed: 0 });
    expect(await readNotification(seeded.notificationId)).toMatchObject({
      status: "pending",
      attempts: 1,
      next_attempt_at: now + 60_000,
      last_error_code: "http_500",
    });

    // Ainda não venceu: não deve haver nova tentativa.
    const early = await deliverPendingNotifications({
      db,
      webhookSecret: SECRET,
      now: now + 59_999,
      fetchImpl,
    });
    expect(early).toEqual({ due: 0, sent: 0, retried: 0, failed: 0 });
    expect(requests).toHaveLength(1);

    const second = await deliverPendingNotifications({
      db,
      webhookSecret: SECRET,
      now: now + 60_000,
      fetchImpl,
    });
    expect(second).toEqual({ due: 1, sent: 0, retried: 1, failed: 0 });
    expect(await readNotification(seeded.notificationId)).toMatchObject({
      status: "pending",
      attempts: 2,
      next_attempt_at: now + 60_000 + 600_000,
      last_error_code: "http_429",
    });

    const third = await deliverPendingNotifications({
      db,
      webhookSecret: SECRET,
      now: now + 60_000 + 600_000,
      fetchImpl,
    });
    expect(third).toEqual({ due: 1, sent: 0, retried: 0, failed: 1 });
    expect(await readNotification(seeded.notificationId)).toMatchObject({
      status: "failed",
      attempts: 3,
      sent_at: null,
      last_error_code: "http_404",
    });

    const afterFailure = await deliverPendingNotifications({
      db,
      webhookSecret: SECRET,
      now: now + 24 * 60 * 60 * 1000,
      fetchImpl,
    });
    expect(afterFailure).toEqual({ due: 0, sent: 0, retried: 0, failed: 0 });

    expect(requests).toHaveLength(3);
    for (const request of requests) {
      expect(request.url).toBe(`${WEBHOOK}?wait=true`);
      expect(request.init?.method).toBe("POST");
      expect(request.init?.redirect).toBe("manual");
      expect(request.init?.headers).toMatchObject({
        "Content-Type": "application/json",
      });
      const body = JSON.parse(String(request.init?.body)) as {
        content: string;
        allowed_mentions: { parse: unknown[] };
      };
      expect(body.allowed_mentions).toEqual({ parse: [] });
      expect(body.content).toContain("Queda detectada");
      expect(body.content).toContain("alert.example.com");
      expect(body.content).toContain("resposta HTTP 503");
    }
  });

  it("marca sucesso com sent_at e não reenvia alertas já entregues", async () => {
    const seeded = await seedAlert({ kind: "resolved" });
    const now = 1_000_000;
    const fetchImpl: FetchLike = async () => new Response(null, { status: 204 });

    const result = await deliverPendingNotifications({
      db,
      webhookSecret: SECRET,
      now,
      fetchImpl,
    });
    expect(result).toEqual({ due: 1, sent: 1, retried: 0, failed: 0 });
    expect(await readNotification(seeded.notificationId)).toMatchObject({
      status: "sent",
      attempts: 1,
      sent_at: now,
      last_error_code: null,
    });

    const again = await deliverPendingNotifications({
      db,
      webhookSecret: SECRET,
      now: now + 60_000,
      fetchImpl,
    });
    expect(again).toEqual({ due: 0, sent: 0, retried: 0, failed: 0 });
  });

  it("desiste após 5 tentativas com backoff de 1, 5, 15 e 60 minutos", async () => {
    const seeded = await seedAlert();
    const fetchImpl: FetchLike = async () => new Response(null, { status: 503 });
    let now = 1_000_000;
    const expectedDelays = [60_000, 300_000, 900_000, 3_600_000];

    for (let attempt = 1; attempt <= 4; attempt += 1) {
      const result = await deliverPendingNotifications({
        db,
        webhookSecret: SECRET,
        now,
        fetchImpl,
      });
      expect(result).toEqual({ due: 1, sent: 0, retried: 1, failed: 0 });
      const row = await readNotification(seeded.notificationId);
      expect(row).toMatchObject({
        status: "pending",
        attempts: attempt,
        next_attempt_at: now + (expectedDelays[attempt - 1] ?? 0),
        last_error_code: "http_503",
      });
      now += expectedDelays[attempt - 1] ?? 0;
    }

    const final = await deliverPendingNotifications({
      db,
      webhookSecret: SECRET,
      now,
      fetchImpl,
    });
    expect(final).toEqual({ due: 1, sent: 0, retried: 0, failed: 1 });
    expect(await readNotification(seeded.notificationId)).toMatchObject({
      status: "failed",
      attempts: 5,
      sent_at: null,
      last_error_code: "http_503",
    });

    const later = await deliverPendingNotifications({
      db,
      webhookSecret: SECRET,
      now: now + 24 * 60 * 60 * 1000,
      fetchImpl,
    });
    expect(later).toEqual({ due: 0, sent: 0, retried: 0, failed: 0 });
  });

  it("trata timeout e erro de rede como retentáveis sem gravar mensagens internas", async () => {
    const seeded = await seedAlert();
    const now = 1_000_000;

    const timeoutFetch: FetchLike = async () => {
      throw new FetchTimeoutError();
    };
    await deliverPendingNotifications({ db, webhookSecret: SECRET, now, fetchImpl: timeoutFetch });
    expect(await readNotification(seeded.notificationId)).toMatchObject({
      status: "pending",
      attempts: 1,
      next_attempt_at: now + 60_000,
      last_error_code: "timeout",
    });

    const networkFetch: FetchLike = async () => {
      throw new Error("reset secreto com URL https://discord.com/api/webhooks/123/token");
    };
    await deliverPendingNotifications({
      db,
      webhookSecret: SECRET,
      now: now + 60_000,
      fetchImpl: networkFetch,
    });
    const row = await readNotification(seeded.notificationId);
    expect(row).toMatchObject({
      status: "pending",
      attempts: 2,
      next_attempt_at: now + 60_000 + 300_000,
      last_error_code: "network",
    });
    expect(JSON.stringify(row)).not.toContain("secreto");
    expect(JSON.stringify(row)).not.toContain("discord.com");
  });

  it("entrega no máximo 3 alertas por invocação e preserva o restante para a próxima", async () => {
    const seeded = await Promise.all([seedAlert(), seedAlert(), seedAlert(), seedAlert()]);
    const now = 1_000_000;
    let calls = 0;
    const fetchImpl: FetchLike = async () => {
      calls += 1;
      return new Response(null, { status: 200 });
    };

    const first = await deliverPendingNotifications({
      db,
      webhookSecret: SECRET,
      now,
      fetchImpl,
    });
    expect(first).toEqual({ due: 3, sent: 3, retried: 0, failed: 0 });
    expect(calls).toBe(3);

    const rows = await Promise.all(seeded.map((item) => readNotification(item.notificationId)));
    expect(rows.filter((row) => row?.status === "sent")).toHaveLength(3);
    expect(rows.filter((row) => row?.status === "pending" && row.attempts === 0)).toHaveLength(1);

    const second = await deliverPendingNotifications({
      db,
      webhookSecret: SECRET,
      now,
      fetchImpl,
    });
    expect(second).toEqual({ due: 1, sent: 1, retried: 0, failed: 0 });
    expect(calls).toBe(4);
  });

  it("falha sem fazer requisição quando o webhook foi removido ou não descriptografa", async () => {
    const missing = await seedAlert({ webhook: "missing" });
    const invalid = await seedAlert({ webhook: "invalid" });
    const now = 1_000_000;
    let calls = 0;
    const fetchImpl: FetchLike = async () => {
      calls += 1;
      return new Response(null, { status: 200 });
    };

    const result = await deliverPendingNotifications({
      db,
      webhookSecret: SECRET,
      now,
      fetchImpl,
    });
    expect(result).toEqual({ due: 2, sent: 0, retried: 0, failed: 2 });
    expect(calls).toBe(0);
    expect(await readNotification(missing.notificationId)).toMatchObject({
      status: "failed",
      attempts: 0,
      last_error_code: "webhook_missing",
    });
    expect(await readNotification(invalid.notificationId)).toMatchObject({
      status: "failed",
      attempts: 0,
      last_error_code: "webhook_invalid",
    });
  });

  it("não segue redirecionamento do Discord e marca a falha como definitiva", async () => {
    const seeded = await seedAlert();
    const now = 1_000_000;
    const calls: Array<RequestInit | undefined> = [];
    const fetchImpl: FetchLike = async (_input, init) => {
      calls.push(init);
      return new Response(null, {
        status: 302,
        headers: { Location: "https://evil.example/roubar" },
      });
    };

    const result = await deliverPendingNotifications({
      db,
      webhookSecret: SECRET,
      now,
      fetchImpl,
    });
    expect(result).toEqual({ due: 1, sent: 0, retried: 0, failed: 1 });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.redirect).toBe("manual");
    expect(await readNotification(seeded.notificationId)).toMatchObject({
      status: "failed",
      attempts: 1,
      last_error_code: "http_302",
    });
  });

  it("usa o índice parcial idx_notifications_pending na consulta da fila", async () => {
    const rows = await testDb
      .prepare(`EXPLAIN QUERY PLAN ${SELECT_PENDING_NOTIFICATIONS_SQL}`)
      .bind(1_000_000, 3)
      .all<{ detail: string }>();
    const plan = rows.results.map((row) => row.detail).join("\n");
    expect(plan).toContain("idx_notifications_pending");
  });
});
