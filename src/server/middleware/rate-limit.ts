import type { MiddlewareHandler } from "hono";

import {
  PUBLIC_STATUS_RATE_LIMIT,
  PUBLIC_STATUS_RATE_LIMIT_WINDOW_MS,
  USER_WRITE_RATE_LIMIT,
  USER_WRITE_RATE_LIMIT_WINDOW_MS,
} from "@/shared/constants";

import { sha256Hex } from "../lib/crypto";
import { ApiError } from "../lib/errors";
import { getClientIp } from "../lib/http";
import { consumeRateLimit } from "../services/rate-limit";
import type { AppEnv } from "../types";

/**
 * Limite de escritas autenticadas: 60 por minuto por usuário (janela fixa no D1).
 * Deve rodar depois de `requireAuth` (usa `c.var.user`).
 */
export const userWriteRateLimit: MiddlewareHandler<AppEnv> = async (c, next) => {
  const user = c.get("user");
  const result = await consumeRateLimit(
    c.get("db"),
    `user-write:${user.id}`,
    USER_WRITE_RATE_LIMIT,
    USER_WRITE_RATE_LIMIT_WINDOW_MS,
    Date.now(),
  );

  if (!result.allowed) {
    throw new ApiError(
      429,
      "rate_limited",
      "Muitas ações em pouco tempo. Aguarde alguns segundos e tente novamente.",
      undefined,
      { "Retry-After": String(result.retryAfterSeconds) },
    );
  }

  await next();
};

/**
 * Limite da API pública de status: 120/min por IP (hash SHA-256 no D1).
 * O IP bruto nunca é armazenado; o cabeçalho confiável é `CF-Connecting-IP`.
 */
export const publicStatusRateLimit: MiddlewareHandler<AppEnv> = async (c, next) => {
  const ipHash = await sha256Hex(getClientIp(c.req.raw));
  const result = await consumeRateLimit(
    c.get("db"),
    `public:ip:${ipHash}`,
    PUBLIC_STATUS_RATE_LIMIT,
    PUBLIC_STATUS_RATE_LIMIT_WINDOW_MS,
    Date.now(),
  );

  if (!result.allowed) {
    throw new ApiError(
      429,
      "rate_limited",
      "Muitas consultas em pouco tempo. Aguarde alguns segundos e tente novamente.",
      undefined,
      { "Retry-After": String(result.retryAfterSeconds) },
    );
  }

  await next();
};
