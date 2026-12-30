import type { MiddlewareHandler } from "hono";
import { getCookie } from "hono/cookie";

import { CSRF_COOKIE_NAME, CSRF_HEADER_NAME, SESSION_COOKIE_NAME } from "@/shared/constants";

import { createDb } from "../db/client";
import { timingSafeEqualStrings } from "../lib/crypto";
import { ApiError } from "../lib/errors";
import { isMutatingMethod, normalizeAppOrigin } from "../lib/http";
import { findSessionUser } from "../services/auth/session";
import type { AppEnv } from "../types";

/** Cria o cliente Drizzle por requisição e o disponibiliza em `c.var.db`. */
export const withDatabase: MiddlewareHandler<AppEnv> = async (c, next) => {
  c.set("db", createDb(c.env.DB));
  await next();
};

/** Cabeçalhos de segurança e `no-store` padrão para todas as respostas da API. */
export const securityHeaders: MiddlewareHandler<AppEnv> = async (c, next) => {
  c.header("Cache-Control", "no-store");
  c.header("X-Content-Type-Options", "nosniff");
  c.header("X-Frame-Options", "DENY");
  c.header("Referrer-Policy", "no-referrer");
  c.header("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=()");
  await next();
};

/** Exige sessão válida (cookie opaco → hash no D1). */
export const requireAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
  const token = getCookie(c, SESSION_COOKIE_NAME);
  if (!token) {
    throw new ApiError(401, "unauthorized", "Faça login para continuar.");
  }

  const session = await findSessionUser(c.get("db"), token, Date.now());
  if (!session) {
    throw new ApiError(401, "unauthorized", "Sua sessão expirou. Entre novamente.");
  }

  c.set("user", session.user);
  c.set("sessionTokenHash", session.tokenHash);
  await next();
};

/**
 * Defesa CSRF em duas camadas: `Origin` precisa ser exatamente a origem configurada
 * e o cabeçalho `X-CSRF-Token` precisa bater com o cookie `__Host-` de CSRF.
 */
export const requireCsrf: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (isMutatingMethod(c.req.method)) {
    const expectedOrigin = normalizeAppOrigin(c.env.APP_ORIGIN);
    if (!expectedOrigin) {
      throw new ApiError(500, "server_misconfigured", "Configuração do servidor incompleta.");
    }

    const requestOrigin = c.req.header("Origin");
    if (requestOrigin !== expectedOrigin) {
      throw new ApiError(403, "origin_not_allowed", "Origem da requisição não permitida.");
    }

    const cookieToken = getCookie(c, CSRF_COOKIE_NAME);
    const headerToken = c.req.header(CSRF_HEADER_NAME);
    if (!cookieToken || !headerToken || !timingSafeEqualStrings(cookieToken, headerToken)) {
      throw new ApiError(
        403,
        "csrf_failed",
        "Não foi possível validar a requisição. Recarregue a página e tente novamente.",
      );
    }
  }

  await next();
};
