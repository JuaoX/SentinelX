import { Hono, type Context } from "hono";
import { getCookie } from "hono/cookie";

import {
  AUTH_CALLBACK_RATE_LIMIT,
  AUTH_START_RATE_LIMIT,
  OAUTH_COOKIE_NAME,
  OAUTH_STATE_TTL_MS,
  RATE_LIMIT_WINDOW_MS,
  SESSION_COOKIE_NAME,
  SESSION_TTL_MS,
} from "@/shared/constants";
import type { MeResponse } from "@/shared/types";

import { sha256Hex, timingSafeEqualStrings } from "../lib/crypto";
import { ApiError } from "../lib/errors";
import { getClientIp } from "../lib/http";
import { requireAuth, requireCsrf } from "../middleware/security";
import {
  clearOAuthCookie,
  clearSessionCookies,
  setOAuthCookie,
  setSessionCookies,
} from "../services/auth/cookies";
import {
  buildGithubAuthorizeUrl,
  createOAuthState,
  exchangeGithubCode,
  OAuthFlowError,
  openOAuthCookie,
  requireGithubOAuthConfig,
  sealOAuthCookie,
} from "../services/auth/oauth";
import {
  createSession,
  deleteSession,
  findSessionUser,
  upsertGithubUser,
} from "../services/auth/session";
import { consumeRateLimit } from "../services/rate-limit";
import type { AppEnv } from "../types";

export const authRoutes = new Hono<AppEnv>();

const RATE_LIMITED_MESSAGE = "Muitas tentativas. Aguarde alguns minutos e tente novamente.";

async function enforceAuthRateLimit(
  c: Context<AppEnv>,
  keyPrefix: string,
  limit: number,
): Promise<void> {
  const clientIp = getClientIp(c.req.raw);
  const ipHash = await sha256Hex(clientIp);
  const result = await consumeRateLimit(
    c.get("db"),
    `${keyPrefix}:ip:${ipHash}`,
    limit,
    RATE_LIMIT_WINDOW_MS,
    Date.now(),
  );

  if (!result.allowed) {
    throw new ApiError(429, "rate_limited", RATE_LIMITED_MESSAGE, undefined, {
      "Retry-After": String(result.retryAfterSeconds),
    });
  }
}

/** Inicia o OAuth: gera state + PKCE (S256), guarda em cookie HttpOnly e redireciona ao GitHub. */
authRoutes.get("/auth/github", async (c) => {
  const config = requireGithubOAuthConfig(c.env);
  await enforceAuthRateLimit(c, "auth:start", AUTH_START_RATE_LIMIT);

  const now = Date.now();
  const { state, verifier, codeChallenge } = await createOAuthState();
  const sealedCookie = await sealOAuthCookie(config.clientSecret, {
    state,
    verifier,
    expiresAt: now + OAUTH_STATE_TTL_MS,
  });

  setOAuthCookie(c, sealedCookie);
  return c.redirect(
    buildGithubAuthorizeUrl({
      origin: config.origin,
      clientId: config.clientId,
      state,
      codeChallenge,
    }),
    302,
  );
});

/** Finaliza o OAuth: valida state, troca código, descarta o token e cria a sessão. */
authRoutes.get("/auth/github/callback", async (c) => {
  const config = requireGithubOAuthConfig(c.env);
  await enforceAuthRateLimit(c, "auth:callback", AUTH_CALLBACK_RATE_LIMIT);

  const fail = (): Response => {
    clearOAuthCookie(c);
    return c.redirect(`${config.origin}/?erro=oauth`, 302);
  };

  const now = Date.now();
  if (c.req.query("error")) {
    return fail();
  }

  const code = c.req.query("code");
  const returnedState = c.req.query("state");
  const rawCookie = getCookie(c, OAUTH_COOKIE_NAME);
  const payload = rawCookie ? await openOAuthCookie(config.clientSecret, rawCookie, now) : null;

  if (
    !payload ||
    !code ||
    !returnedState ||
    !timingSafeEqualStrings(payload.state, returnedState)
  ) {
    return fail();
  }

  let profile: Awaited<ReturnType<typeof exchangeGithubCode>>;
  try {
    profile = await exchangeGithubCode({
      origin: config.origin,
      clientId: config.clientId,
      clientSecret: config.clientSecret,
      code,
      codeVerifier: payload.verifier,
    });
  } catch (error) {
    console.error("github_oauth_failed", {
      reason: error instanceof OAuthFlowError ? error.code : "unknown",
    });
    return fail();
  }

  const db = c.get("db");
  const user = await upsertGithubUser(db, profile, now);
  const session = await createSession(db, user.id, now, SESSION_TTL_MS);

  setSessionCookies(c, session);
  clearOAuthCookie(c);
  return c.redirect(`${config.origin}/app`, 302);
});

/** Retorna o usuário da sessão atual ou `null`. Nunca confia em dados do cliente. */
authRoutes.get("/auth/me", async (c) => {
  const token = getCookie(c, SESSION_COOKIE_NAME);
  const session = token ? await findSessionUser(c.get("db"), token, Date.now()) : null;

  if (token && !session) {
    // Cookie antigo/expirado: limpa para o navegador não continuar enviando lixo.
    clearSessionCookies(c);
  }

  const body: MeResponse = { user: session?.user ?? null };
  return c.json(body, 200);
});

/** Logout exige sessão + CSRF; apaga a sessão no D1 e limpa os cookies. */
authRoutes.post("/auth/logout", requireAuth, requireCsrf, async (c) => {
  await deleteSession(c.get("db"), c.get("sessionTokenHash"));
  clearSessionCookies(c);
  return c.body(null, 204);
});
