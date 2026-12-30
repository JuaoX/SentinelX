import { CSRF_COOKIE_NAME, CSRF_HEADER_NAME } from "@/shared/constants";
import type { ApiErrorBody } from "@/shared/types";

/** Interface mínima de um schema Zod (evita acoplar o cliente a detalhes de versão). */
export interface ResponseParser<T> {
  safeParse(input: unknown): { success: true; data: T } | { success: false };
}

export class ApiRequestError extends Error {
  readonly status: number;
  readonly code: string;
  readonly fieldErrors?: Record<string, string[]>;

  constructor(
    status: number,
    code: string,
    message: string,
    fieldErrors?: Record<string, string[]>,
  ) {
    super(message);
    this.name = "ApiRequestError";
    this.status = status;
    this.code = code;
    this.fieldErrors = fieldErrors;
  }
}

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

const NETWORK_ERROR_MESSAGE =
  "Não foi possível conectar ao servidor. Verifique sua internet e tente novamente.";

const FALLBACK_ERROR_MESSAGE = "Algo deu errado. Tente novamente.";

/** Lê um cookie não-HttpOnly (usado só para o token CSRF double-submit). */
export function readCookie(name: string): string | null {
  if (typeof document === "undefined") {
    return null;
  }

  const prefix = `${name}=`;
  for (const part of document.cookie.split(";")) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) {
      const rawValue = trimmed.slice(prefix.length);
      try {
        return decodeURIComponent(rawValue);
      } catch {
        return rawValue;
      }
    }
  }
  return null;
}

export interface ApiRequestOptions<T> {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  schema?: ResponseParser<T>;
  signal?: AbortSignal;
}

/**
 * Wrapper único de `fetch` para a API do SentinelX:
 * - envia cookies da mesma origem;
 * - adiciona o cabeçalho `X-CSRF-Token` em métodos mutantes;
 * - converte erros HTTP/rede em `ApiRequestError` com mensagem em pt-BR;
 * - valida a resposta com Zod quando um schema é informado.
 */
export async function apiRequest<T = void>(
  path: string,
  options: ApiRequestOptions<T> = {},
): Promise<T> {
  const method = (options.method ?? "GET").toUpperCase();
  const headers = new Headers({ Accept: "application/json" });
  let body: string | undefined;

  if (options.body !== undefined) {
    headers.set("Content-Type", "application/json");
    body = JSON.stringify(options.body);
  }

  if (MUTATING_METHODS.has(method)) {
    const csrfToken = readCookie(CSRF_COOKIE_NAME);
    if (csrfToken) {
      headers.set(CSRF_HEADER_NAME, csrfToken);
    }
  }

  let response: Response;
  try {
    response = await fetch(path, {
      method,
      headers,
      body,
      credentials: "same-origin",
      signal: options.signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw error;
    }
    throw new ApiRequestError(0, "network_error", NETWORK_ERROR_MESSAGE);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const contentType = response.headers.get("content-type") ?? "";
  let payload: unknown = null;
  if (contentType.includes("application/json")) {
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
  }

  if (!response.ok) {
    const errorBody = payload as Partial<ApiErrorBody> | null;
    throw new ApiRequestError(
      response.status,
      errorBody?.error?.code ?? "request_failed",
      errorBody?.error?.message ?? FALLBACK_ERROR_MESSAGE,
      errorBody?.error?.fieldErrors,
    );
  }

  if (options.schema) {
    const parsed = options.schema.safeParse(payload);
    if (!parsed.success) {
      throw new ApiRequestError(
        response.status,
        "invalid_response",
        "O servidor respondeu em um formato inesperado. Recarregue a página e tente novamente.",
      );
    }
    return parsed.data;
  }

  return payload as T;
}
