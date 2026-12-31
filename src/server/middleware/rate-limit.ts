import type { MiddlewareHandler } from "hono";

import { USER_WRITE_RATE_LIMIT, USER_WRITE_RATE_LIMIT_WINDOW_MS } from "@/shared/constants";

import { ApiError } from "../lib/errors";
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
