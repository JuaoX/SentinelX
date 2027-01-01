import { ALERT_BATCH_SIZE, ALERT_MAX_ATTEMPTS, ALERT_TIMEOUT_MS } from "@/shared/constants";
import type { CheckErrorCode } from "@/shared/schemas/monitors";

import type { Database } from "../../db/client";
import { FetchTimeoutError, fetchWithTimeout, type FetchLike } from "../../lib/fetch";
import { classifyFetchError } from "../check/executor";
import { decryptWebhookUrl } from "../monitors/webhook";
import { buildDiscordPayload } from "./message";
import { classifyDiscordResponse, nextAlertDelayMs } from "./retry";

/** Query da fila: pendências vencidas, com incidente e monitor para montar o alerta. */
export const SELECT_PENDING_NOTIFICATIONS_SQL = `
  SELECT n.id, n.incident_id, n.kind, n.attempts,
         m.id AS monitor_id, m.name AS monitor_name, m.url AS monitor_url,
         m.webhook_url_encrypted,
         i.started_at, i.opened_at, i.resolved_at, i.cause_code, i.cause_http_status
  FROM notifications n
  JOIN incidents i ON i.id = n.incident_id
  JOIN monitors m ON m.id = i.monitor_id
  WHERE n.status = 'pending' AND n.next_attempt_at <= ?
  ORDER BY n.next_attempt_at ASC, n.created_at ASC, n.id ASC
  LIMIT ?
`;

interface PendingNotificationRow {
  id: string;
  incident_id: string;
  kind: "opened" | "resolved";
  attempts: number;
  monitor_id: string;
  monitor_name: string;
  monitor_url: string;
  webhook_url_encrypted: string | null;
  started_at: number;
  opened_at: number;
  resolved_at: number | null;
  cause_code: CheckErrorCode | null;
  cause_http_status: number | null;
}

const MARK_SENT_SQL = `
  UPDATE notifications
  SET status = 'sent', attempts = attempts + 1, sent_at = ?, last_error_code = NULL, updated_at = ?
  WHERE id = ? AND status = 'pending'
`;

const MARK_RETRY_SQL = `
  UPDATE notifications
  SET attempts = ?, next_attempt_at = ?, last_error_code = ?, updated_at = ?
  WHERE id = ? AND status = 'pending'
`;

const MARK_FAILED_SQL = `
  UPDATE notifications
  SET status = 'failed', attempts = ?, last_error_code = ?, updated_at = ?
  WHERE id = ? AND status = 'pending'
`;

const MARK_FAILED_WITHOUT_ATTEMPT_SQL = `
  UPDATE notifications
  SET status = 'failed', last_error_code = ?, updated_at = ?
  WHERE id = ? AND status = 'pending'
`;

export interface DeliverNotificationsParams {
  db: Database;
  webhookSecret: string;
  now: number;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
}

export interface DeliverNotificationsResult {
  due: number;
  sent: number;
  retried: number;
  failed: number;
}

type SingleDeliveryResult = "sent" | "retried" | "failed";

async function markSent(db: Database, id: string, now: number): Promise<void> {
  await db.$client.prepare(MARK_SENT_SQL).bind(now, now, id).run();
}

async function markFinished(
  db: Database,
  id: string,
  attemptsAfter: number,
  errorCode: string,
  now: number,
): Promise<"failed"> {
  await db.$client.prepare(MARK_FAILED_SQL).bind(attemptsAfter, errorCode, now, id).run();
  return "failed";
}

async function markRetry(
  db: Database,
  id: string,
  attemptsAfter: number,
  errorCode: string,
  retryAfterMs: number | null,
  now: number,
): Promise<"retried" | "failed"> {
  if (attemptsAfter >= ALERT_MAX_ATTEMPTS) {
    return markFinished(db, id, attemptsAfter, errorCode, now);
  }

  const delayMs = nextAlertDelayMs(attemptsAfter, retryAfterMs);
  if (delayMs === null) {
    return markFinished(db, id, attemptsAfter, errorCode, now);
  }

  await db.$client
    .prepare(MARK_RETRY_SQL)
    .bind(attemptsAfter, now + delayMs, errorCode, now, id)
    .run();
  return "retried";
}

function discardBody(response: Response): void {
  try {
    const cancellation = response.body?.cancel();
    if (cancellation) {
      void cancellation.catch(() => undefined);
    }
  } catch {
    // O corpo nunca é armazenado; falha ao cancelar não muda o resultado.
  }
}

function webhookWithWait(url: string): string {
  const target = new URL(url);
  target.searchParams.set("wait", "true");
  return target.toString();
}

function classifyNetworkError(error: unknown): string {
  if (error instanceof FetchTimeoutError) {
    return "timeout";
  }
  const code = classifyFetchError(error);
  return code === "tls" ? "tls" : code === "timeout" ? "timeout" : "network";
}

async function attemptDiscordDelivery(
  row: PendingNotificationRow,
  webhookUrl: string,
  fetchImpl: FetchLike,
  timeoutMs: number,
  now: number,
): Promise<
  | { type: "sent" }
  | { type: "retry"; errorCode: string; retryAfterMs: number | null }
  | { type: "failed"; errorCode: string }
> {
  const payload = buildDiscordPayload({
    kind: row.kind,
    monitorName: row.monitor_name,
    monitorUrl: row.monitor_url,
    startedAt: row.started_at,
    openedAt: row.opened_at,
    resolvedAt: row.resolved_at,
    causeCode: row.cause_code,
    causeHttpStatus: row.cause_http_status,
  });

  let response: Response;
  try {
    response = await fetchWithTimeout(
      fetchImpl,
      webhookWithWait(webhookUrl),
      {
        method: "POST",
        redirect: "manual",
        cache: "no-store",
        headers: {
          "Content-Type": "application/json",
          "User-Agent": "SentinelX/1.0",
        },
        body: JSON.stringify(payload),
      },
      timeoutMs,
    );
  } catch (error) {
    return { type: "retry", errorCode: classifyNetworkError(error), retryAfterMs: null };
  }

  const retryAfter = response.headers.get("retry-after");
  const status = response.status;
  discardBody(response);
  return classifyDiscordResponse(status, retryAfter, now);
}

async function deliverOne(
  db: Database,
  row: PendingNotificationRow,
  params: DeliverNotificationsParams,
  fetchImpl: FetchLike,
  timeoutMs: number,
): Promise<SingleDeliveryResult> {
  const { now, webhookSecret } = params;

  // Falhas de configuração não fazem requisição e são definitivas.
  if (!row.webhook_url_encrypted) {
    await db.$client
      .prepare(MARK_FAILED_WITHOUT_ATTEMPT_SQL)
      .bind("webhook_missing", now, row.id)
      .run();
    return "failed";
  }

  const webhookUrl =
    webhookSecret.length > 0
      ? await decryptWebhookUrl(webhookSecret, row.webhook_url_encrypted)
      : null;
  if (!webhookUrl) {
    await db.$client
      .prepare(MARK_FAILED_WITHOUT_ATTEMPT_SQL)
      .bind("webhook_invalid", now, row.id)
      .run();
    return "failed";
  }

  const outcome = await attemptDiscordDelivery(row, webhookUrl, fetchImpl, timeoutMs, now);
  const attemptsAfter = row.attempts + 1;

  if (outcome.type === "sent") {
    await markSent(db, row.id, now);
    return "sent";
  }
  if (outcome.type === "failed") {
    return markFinished(db, row.id, attemptsAfter, outcome.errorCode, now);
  }
  return markRetry(db, row.id, attemptsAfter, outcome.errorCode, outcome.retryAfterMs, now);
}

/**
 * Entrega até 3 alertas pendentes vencidos por invocação do cron.
 *
 * - O webhook é descriptografado na hora e nunca é logado nem persistido em claro.
 * - Requisições não seguem redirecionamentos e usam `?wait=true` para confirmação real.
 * - 2xx marca `sent`; 429/5xx/rede/timeout tentam de novo com backoff (até 5 tentativas);
 *   401/403/404 e demais 4xx/3xx marcam `failed` definitivamente.
 * - A resposta do Discord é descartada e nunca armazenada.
 */
export async function deliverPendingNotifications({
  db,
  webhookSecret,
  now,
  fetchImpl = (input, init) => fetch(input, init),
  timeoutMs = ALERT_TIMEOUT_MS,
}: DeliverNotificationsParams): Promise<DeliverNotificationsResult> {
  const dueRows = await db.$client
    .prepare(SELECT_PENDING_NOTIFICATIONS_SQL)
    .bind(now, ALERT_BATCH_SIZE)
    .all<PendingNotificationRow>();
  const rows = dueRows.results;

  const result: DeliverNotificationsResult = {
    due: rows.length,
    sent: 0,
    retried: 0,
    failed: 0,
  };

  for (const row of rows) {
    const outcome = await deliverOne(db, row, { db, webhookSecret, now }, fetchImpl, timeoutMs);
    if (outcome === "sent") {
      result.sent += 1;
    } else if (outcome === "retried") {
      result.retried += 1;
    } else {
      result.failed += 1;
    }
  }

  return result;
}
