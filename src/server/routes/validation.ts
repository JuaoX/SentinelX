import type { Context } from "hono";
import type { z } from "zod";

import { ApiError } from "../lib/errors";

const MAX_JSON_BODY_BYTES = 16 * 1024;

/** Lê o corpo JSON com limite de tamanho e mensagem amigável para JSON inválido. */
export async function readJsonBody(c: Context): Promise<unknown> {
  const contentLength = c.req.header("Content-Length");
  if (contentLength && Number(contentLength) > MAX_JSON_BODY_BYTES) {
    throw new ApiError(413, "payload_too_large", "O corpo da requisição é grande demais.");
  }

  const text = await c.req.text();
  if (text.length > MAX_JSON_BODY_BYTES) {
    throw new ApiError(413, "payload_too_large", "O corpo da requisição é grande demais.");
  }

  if (!text.trim()) {
    throw new ApiError(400, "bad_request", "Envie um corpo JSON válido.");
  }

  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new ApiError(400, "bad_request", "Envie um corpo JSON válido.");
  }
}

/** Converte erros do Zod no formato `fieldErrors` usado pela API. */
export function validationError(error: z.ZodError): ApiError {
  const fieldErrors: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const first = issue.path[0];
    const field = typeof first === "string" && first.length > 0 ? first : "_form";
    (fieldErrors[field] ??= []).push(issue.message);
  }

  return new ApiError(422, "validation_error", "Verifique os campos destacados.", fieldErrors);
}

/** Valida o corpo JSON com um schema Zod; erro vira `422 validation_error`. */
export async function parseJsonBody<T>(c: Context, schema: z.ZodType<T>): Promise<T> {
  const body = await readJsonBody(c);
  const result = schema.safeParse(body);
  if (!result.success) {
    throw validationError(result.error);
  }
  return result.data;
}
