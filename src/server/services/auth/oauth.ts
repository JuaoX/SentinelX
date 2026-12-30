import { z } from "zod";

import { OAUTH_REQUEST_TIMEOUT_MS } from "@/shared/constants";

import { createPkcePair, decryptJson, encryptJson, randomToken } from "../../lib/crypto";
import { ApiError } from "../../lib/errors";
import { fetchWithTimeout, type FetchLike } from "../../lib/fetch";
import { normalizeAppOrigin } from "../../lib/http";

const GITHUB_AUTHORIZE_URL = "https://github.com/login/oauth/authorize";
const GITHUB_TOKEN_URL = "https://github.com/login/oauth/access_token";
const GITHUB_USER_URL = "https://api.github.com/user";
const OAUTH_COOKIE_PURPOSE = "oauth-state-cookie:v1";

const oauthCookieSchema = z.object({
  state: z.string().min(1).max(200),
  verifier: z.string().min(43).max(128),
  expiresAt: z.number().int().positive(),
});

export type OAuthCookiePayload = z.infer<typeof oauthCookieSchema>;

const tokenResponseSchema = z.object({
  access_token: z.string().min(1),
});

const githubProfileSchema = z.object({
  id: z
    .union([z.number().int().positive(), z.string().regex(/^\d+$/u)])
    .transform((value) => String(value)),
  login: z.string().min(1).max(100),
  name: z.string().max(200).nullish(),
  avatar_url: z.string().max(2048).nullish(),
});

export interface GithubProfile {
  githubId: string;
  login: string;
  name: string | null;
  avatarUrl: string | null;
}

export interface GithubOAuthConfig {
  origin: string;
  clientId: string;
  clientSecret: string;
}

export class OAuthFlowError extends Error {
  readonly code:
    "token_exchange_failed" | "invalid_token_response" | "profile_fetch_failed" | "invalid_profile";

  constructor(code: OAuthFlowError["code"]) {
    super(`GitHub OAuth flow failed: ${code}`);
    this.name = "OAuthFlowError";
    this.code = code;
  }
}

export function requireGithubOAuthConfig(env: Env): GithubOAuthConfig {
  const origin = normalizeAppOrigin(env.APP_ORIGIN);
  const clientId = env.GITHUB_CLIENT_ID?.trim();
  const clientSecret = env.GITHUB_CLIENT_SECRET;
  if (!origin || !clientId || !clientSecret) {
    throw new ApiError(500, "server_misconfigured", "Configuração do servidor incompleta.");
  }

  return { origin, clientId, clientSecret };
}

export function getGithubCallbackUrl(origin: string): string {
  return `${origin}/api/auth/github/callback`;
}

export function buildGithubAuthorizeUrl(options: {
  origin: string;
  clientId: string;
  state: string;
  codeChallenge: string;
}): string {
  const url = new URL(GITHUB_AUTHORIZE_URL);
  url.searchParams.set("client_id", options.clientId);
  url.searchParams.set("redirect_uri", getGithubCallbackUrl(options.origin));
  url.searchParams.set("scope", "read:user");
  url.searchParams.set("state", options.state);
  url.searchParams.set("code_challenge", options.codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  return url.toString();
}

export async function createOAuthState(): Promise<{
  state: string;
  verifier: string;
  codeChallenge: string;
}> {
  const state = randomToken(32);
  const { verifier, challenge } = await createPkcePair();
  return { state, verifier, codeChallenge: challenge };
}

export function sealOAuthCookie(secret: string, payload: OAuthCookiePayload): Promise<string> {
  return encryptJson(secret, OAUTH_COOKIE_PURPOSE, payload);
}

export async function openOAuthCookie(
  secret: string,
  value: string,
  now: number,
): Promise<OAuthCookiePayload | null> {
  const payload = await decryptJson(secret, OAUTH_COOKIE_PURPOSE, value, oauthCookieSchema);
  if (!payload || payload.expiresAt <= now) {
    return null;
  }
  return payload;
}

/**
 * Aceita apenas avatares oficiais do GitHub por HTTPS. Qualquer outro valor vira `null`
 * para não guardar URLs inesperadas vindas de terceiros.
 */
export function sanitizeGithubAvatarUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) {
    return null;
  }

  try {
    const url = new URL(rawUrl);
    if (url.protocol !== "https:" || url.hostname !== "avatars.githubusercontent.com") {
      return null;
    }
    return url.toString();
  } catch {
    return null;
  }
}

export async function exchangeGithubCode(options: {
  origin: string;
  clientId: string;
  clientSecret: string;
  code: string;
  codeVerifier: string;
  fetchImpl?: FetchLike;
}): Promise<GithubProfile> {
  const fetchImpl = options.fetchImpl ?? fetch;

  let tokenResponse: Response;
  try {
    tokenResponse = await fetchWithTimeout(
      fetchImpl,
      GITHUB_TOKEN_URL,
      {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          "User-Agent": "SentinelX",
        },
        body: JSON.stringify({
          client_id: options.clientId,
          client_secret: options.clientSecret,
          code: options.code,
          redirect_uri: getGithubCallbackUrl(options.origin),
          code_verifier: options.codeVerifier,
        }),
      },
      OAUTH_REQUEST_TIMEOUT_MS,
    );
  } catch {
    throw new OAuthFlowError("token_exchange_failed");
  }

  if (!tokenResponse.ok) {
    tokenResponse.body?.cancel().catch(() => undefined);
    throw new OAuthFlowError("token_exchange_failed");
  }

  let accessToken: string;
  try {
    const parsed = tokenResponseSchema.safeParse(await tokenResponse.json());
    if (!parsed.success) {
      throw new OAuthFlowError("invalid_token_response");
    }
    accessToken = parsed.data.access_token;
  } catch (error) {
    if (error instanceof OAuthFlowError) {
      throw error;
    }
    throw new OAuthFlowError("invalid_token_response");
  }

  // O token do GitHub vive apenas nesta função e é descartado ao final; nunca é persistido.
  let profileResponse: Response;
  try {
    profileResponse = await fetchWithTimeout(
      fetchImpl,
      GITHUB_USER_URL,
      {
        method: "GET",
        headers: {
          Accept: "application/vnd.github+json",
          Authorization: `Bearer ${accessToken}`,
          "User-Agent": "SentinelX",
          "X-GitHub-Api-Version": "2022-11-28",
        },
      },
      OAUTH_REQUEST_TIMEOUT_MS,
    );
  } catch {
    throw new OAuthFlowError("profile_fetch_failed");
  }

  if (!profileResponse.ok) {
    profileResponse.body?.cancel().catch(() => undefined);
    throw new OAuthFlowError("profile_fetch_failed");
  }

  let profile: GithubProfile;
  try {
    const parsed = githubProfileSchema.safeParse(await profileResponse.json());
    if (!parsed.success) {
      throw new OAuthFlowError("invalid_profile");
    }
    profile = {
      githubId: parsed.data.id,
      login: parsed.data.login,
      name: parsed.data.name?.trim() || null,
      avatarUrl: sanitizeGithubAvatarUrl(parsed.data.avatar_url),
    };
  } catch (error) {
    if (error instanceof OAuthFlowError) {
      throw error;
    }
    throw new OAuthFlowError("invalid_profile");
  }

  return profile;
}
