import { CHECK_TIMEOUT_MS, MAX_REDIRECTS } from "@/shared/constants";
import type { CheckErrorCode } from "@/shared/schemas/monitors";
import { validateMonitorUrl } from "@/shared/validation/monitors";

import { FetchTimeoutError, fetchWithTimeout, type FetchLike } from "../../lib/fetch";

export interface MonitorCheckResult {
  status: "up" | "down";
  httpStatus: number | null;
  responseTimeMs: number | null;
  errorCode: CheckErrorCode | null;
  /** Momento em que a verificação terminou (ms UTC). */
  checkedAt: number;
}

export interface RunMonitorCheckOptions {
  fetchImpl?: FetchLike;
  timeoutMs?: number;
  maxRedirects?: number;
  /** Relógio injetável para testes determinísticos. */
  now?: () => number;
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const USER_AGENT = "SentinelX/1.0";
const ACCEPT_HEADER = "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8";

/** `fetch` global resolvido em tempo de chamada (permite mock em testes). */
export const defaultFetch: FetchLike = (input, init) => fetch(input, init);

/** Mapeia exceções de rede para códigos seguros, sem persistir mensagens internas. */
export function classifyFetchError(error: unknown): CheckErrorCode {
  if (error instanceof FetchTimeoutError) {
    return "timeout";
  }
  if (error instanceof Error) {
    const label = `${error.name} ${error.message}`;
    if (
      error.name === "AbortError" ||
      error.name === "TimeoutError" ||
      /timed? ?out|aborted/iu.test(label)
    ) {
      return "timeout";
    }
    if (/tls|ssl|certificate|\bcert\b/iu.test(label)) {
      return "tls";
    }
    return "network";
  }
  return "unknown";
}

function discardBody(response: Response): void {
  try {
    const cancellation = response.body?.cancel();
    if (cancellation) {
      void cancellation.catch(() => undefined);
    }
  } catch {
    // O corpo é descartado de qualquer forma; falhas ao cancelar não alteram o resultado.
  }
}

function failedResult(
  errorCode: CheckErrorCode,
  checkedAt: number,
  httpStatus: number | null = null,
  responseTimeMs: number | null = null,
): MonitorCheckResult {
  return {
    status: "down",
    httpStatus,
    responseTimeMs,
    errorCode,
    checkedAt,
  };
}

/**
 * Executa uma verificação HTTP anônima do monitor.
 *
 * - Somente URL validada pelas regras de SSRF (inclusive a cada redirecionamento).
 * - `GET` sem cookies/credenciais, `redirect: "manual"` e corpo sempre descartado.
 * - Até 3 redirecionamentos, com orçamento total de 10 s entre todos os saltos.
 * - "No ar" somente para resposta final 2xx; o tempo de resposta é medido até os
 *   cabeçalhos da resposta final (incluindo redirecionamentos), inclusive em 4xx/5xx.
 * - Nunca lança por falhas de rede/URL: sempre devolve um resultado seguro.
 */
export async function runMonitorCheck(
  rawUrl: string,
  options: RunMonitorCheckOptions = {},
): Promise<MonitorCheckResult> {
  const fetchImpl = options.fetchImpl ?? defaultFetch;
  const timeoutMs = options.timeoutMs ?? CHECK_TIMEOUT_MS;
  const maxRedirects = options.maxRedirects ?? MAX_REDIRECTS;
  const now = options.now ?? Date.now;

  const startedAt = now();
  const deadline = startedAt + timeoutMs;

  const initial = validateMonitorUrl(rawUrl);
  if (!initial.ok) {
    return failedResult("blocked_url", now());
  }

  let currentUrl = initial.url;
  let redirectCount = 0;

  for (;;) {
    const remaining = deadline - now();
    if (remaining <= 0) {
      return failedResult("timeout", now());
    }

    let response: Response;
    try {
      response = await fetchWithTimeout(
        fetchImpl,
        currentUrl,
        {
          method: "GET",
          redirect: "manual",
          cache: "no-store",
          // Sem cookies/credenciais: nenhum header de autenticação é enviado.
          headers: {
            "User-Agent": USER_AGENT,
            Accept: ACCEPT_HEADER,
          },
        },
        remaining,
      );
    } catch (error) {
      return failedResult(classifyFetchError(error), now());
    }

    const status = response.status;

    if (REDIRECT_STATUSES.has(status)) {
      const location = response.headers.get("location");
      discardBody(response);

      if (redirectCount >= maxRedirects) {
        return failedResult("too_many_redirects", now());
      }
      if (!location) {
        return failedResult("invalid_redirect", now());
      }

      let resolved: URL;
      try {
        resolved = new URL(location, currentUrl);
      } catch {
        return failedResult("invalid_redirect", now());
      }

      if (resolved.protocol !== "http:" && resolved.protocol !== "https:") {
        return failedResult("invalid_redirect", now());
      }

      const validated = validateMonitorUrl(resolved.toString());
      if (!validated.ok) {
        return failedResult("blocked_url", now());
      }

      redirectCount += 1;
      currentUrl = validated.url;
      continue;
    }

    discardBody(response);
    const finishedAt = now();
    const responseTimeMs = Math.max(0, finishedAt - startedAt);

    if (status >= 200 && status <= 299) {
      return {
        status: "up",
        httpStatus: status,
        responseTimeMs,
        errorCode: null,
        checkedAt: finishedAt,
      };
    }

    return failedResult("http_status", finishedAt, status, responseTimeMs);
  }
}
