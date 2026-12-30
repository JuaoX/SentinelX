import { afterEach, describe, expect, it, vi } from "vitest";

import { sealOAuthCookie } from "@/server/services/auth/oauth";
import { sha256Base64Url, sha256Hex } from "@/server/lib/crypto";
import {
  AUTH_START_RATE_LIMIT,
  CSRF_COOKIE_NAME,
  CSRF_HEADER_NAME,
  OAUTH_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  SESSION_TTL_SECONDS,
} from "@/shared/constants";

import {
  TEST_GITHUB_CLIENT_SECRET,
  TEST_ORIGIN,
  buildCookieHeader,
  cookiePair,
  extractCookieValue,
  findSetCookie,
  getSetCookieHeaders,
  testDb,
  workerFetch,
} from "./helpers";

interface MockProfile {
  id: number;
  login: string;
  name: string | null;
  avatar_url: string | null;
  email?: string;
}

const DEFAULT_PROFILE: MockProfile = {
  id: 583231,
  login: "octocat",
  name: "The Octocat",
  avatar_url: "https://avatars.githubusercontent.com/u/583231?v=4",
  email: "should-not-be-stored@example.com",
};

const ACCESS_TOKEN = "gho_test_access_token_should_be_discarded";
const AUTH_CODE = "oauth-code-should-not-be-logged";

interface FetchCall {
  url: string;
  method: string;
  headers: Headers;
  body: string | null;
}

function installGithubMock(
  profile: MockProfile = DEFAULT_PROFILE,
  tokenResponse: { status?: number; body?: unknown } = {},
) {
  const calls: FetchCall[] = [];
  const spy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url =
      typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const headers = new Headers(init?.headers);
    const body = typeof init?.body === "string" ? init.body : null;
    calls.push({ url, method: init?.method ?? "GET", headers, body });

    if (url === "https://github.com/login/oauth/access_token") {
      if (tokenResponse.status && tokenResponse.status >= 400) {
        return new Response("upstream failure", { status: tokenResponse.status });
      }
      return new Response(
        JSON.stringify(
          tokenResponse.body ?? {
            access_token: ACCESS_TOKEN,
            token_type: "bearer",
            scope: "read:user",
          },
        ),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }

    if (url === "https://api.github.com/user") {
      return new Response(JSON.stringify(profile), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    throw new Error(`URL externa inesperada no teste: ${url}`);
  });

  return { spy, calls };
}

async function startLogin(ip = "203.0.113.10") {
  const start = await workerFetch("/api/auth/github", {
    headers: { "CF-Connecting-IP": ip },
  });
  expect(start.status).toBe(302);
  const location = start.headers.get("location");
  expect(location).toBeTruthy();
  const authorizeUrl = new URL(location ?? "");
  const oauthCookie = findSetCookie(start, OAUTH_COOKIE_NAME);
  expect(oauthCookie).toBeTruthy();

  return {
    start,
    authorizeUrl,
    state: authorizeUrl.searchParams.get("state") ?? "",
    oauthCookie: oauthCookie ?? "",
  };
}

async function completeCallback(
  state: string,
  oauthCookie: string,
  options: { ip?: string; code?: string } = {},
) {
  return workerFetch(
    `/api/auth/github/callback?code=${encodeURIComponent(options.code ?? AUTH_CODE)}&state=${encodeURIComponent(state)}`,
    {
      headers: {
        "CF-Connecting-IP": options.ip ?? "203.0.113.10",
        Cookie: cookiePair(oauthCookie),
      },
    },
  );
}

function readAuthCookies(response: Response) {
  const sessionHeader = findSetCookie(response, SESSION_COOKIE_NAME);
  const csrfHeader = findSetCookie(response, CSRF_COOKIE_NAME);
  if (!sessionHeader || !csrfHeader) {
    throw new Error("Cookies de sessão/CSRF ausentes na resposta");
  }

  const sessionToken = extractCookieValue(sessionHeader, SESSION_COOKIE_NAME);
  const csrfToken = extractCookieValue(csrfHeader, CSRF_COOKIE_NAME);
  return {
    sessionHeader,
    csrfHeader,
    sessionToken,
    csrfToken,
    cookies: {
      [SESSION_COOKIE_NAME]: sessionToken,
      [CSRF_COOKIE_NAME]: csrfToken,
    },
  };
}

async function loginWithMock(profile: MockProfile = DEFAULT_PROFILE, ip = "203.0.113.10") {
  const loginStart = await startLogin(ip);
  const github = installGithubMock(profile);
  const callback = await completeCallback(loginStart.state, loginStart.oauthCookie, { ip });
  const auth = readAuthCookies(callback);
  return { ...loginStart, github, callback, ...auth };
}

function countRows(table: "users" | "sessions") {
  return testDb
    .prepare(`SELECT COUNT(*) AS total FROM ${table}`)
    .first<{ total: number }>()
    .then((row) => row?.total ?? 0);
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("OAuth GitHub (state + PKCE)", () => {
  it("inicia o login com redirect ao GitHub e cookie __Host- HttpOnly/Secure", async () => {
    const { start, authorizeUrl, oauthCookie } = await startLogin();

    expect(authorizeUrl.origin).toBe("https://github.com");
    expect(authorizeUrl.pathname).toBe("/login/oauth/authorize");
    expect(authorizeUrl.searchParams.get("client_id")).toBe("test-github-client-id");
    expect(authorizeUrl.searchParams.get("redirect_uri")).toBe(
      `${TEST_ORIGIN}/api/auth/github/callback`,
    );
    expect(authorizeUrl.searchParams.get("scope")).toBe("read:user");
    expect(authorizeUrl.searchParams.get("code_challenge_method")).toBe("S256");
    expect(authorizeUrl.searchParams.get("state")?.length).toBeGreaterThanOrEqual(32);
    expect(authorizeUrl.searchParams.get("code_challenge")?.length).toBe(43);

    const lowerCookie = oauthCookie.toLowerCase();
    expect(oauthCookie.startsWith(`${OAUTH_COOKIE_NAME}=v1.`)).toBe(true);
    expect(lowerCookie).toContain("httponly");
    expect(lowerCookie).toContain("secure");
    expect(lowerCookie).toContain("samesite=lax");
    expect(lowerCookie).toContain("path=/");
    expect(lowerCookie).toContain("max-age=600");
    expect(lowerCookie).not.toContain("domain=");
    expect(start.headers.get("cache-control")).toBe("no-store");
  });

  it("conclui o login, descarta o token do GitHub e persiste só o hash da sessão", async () => {
    const before = Date.now();
    const login = await loginWithMock();

    expect(login.callback.status).toBe(302);
    expect(login.callback.headers.get("location")).toBe(`${TEST_ORIGIN}/app`);
    expect(login.callback.headers.get("cache-control")).toBe("no-store");

    // 1) Troca do código com PKCE e 2) leitura do perfil com o token temporário.
    expect(login.github.calls).toHaveLength(2);
    const tokenCall = login.github.calls[0];
    const profileCall = login.github.calls[1];
    expect(tokenCall?.url).toBe("https://github.com/login/oauth/access_token");
    expect(tokenCall?.method).toBe("POST");
    expect(tokenCall?.headers.get("content-type")).toBe("application/json");
    const tokenBody = JSON.parse(tokenCall?.body ?? "{}") as Record<string, string>;
    expect(tokenBody).toMatchObject({
      client_id: "test-github-client-id",
      client_secret: TEST_GITHUB_CLIENT_SECRET,
      code: AUTH_CODE,
      redirect_uri: `${TEST_ORIGIN}/api/auth/github/callback`,
    });
    expect(await sha256Base64Url(tokenBody.code_verifier ?? "")).toBe(
      login.authorizeUrl.searchParams.get("code_challenge"),
    );

    expect(profileCall?.url).toBe("https://api.github.com/user");
    expect(profileCall?.method).toBe("GET");
    expect(profileCall?.headers.get("authorization")).toBe(`Bearer ${ACCESS_TOKEN}`);

    // Cookies: sessão e CSRF com flags corretas; cookie OAuth apagado.
    const lowerSession = login.sessionHeader.toLowerCase();
    expect(lowerSession).toContain("httponly");
    expect(lowerSession).toContain("secure");
    expect(lowerSession).toContain("samesite=lax");
    expect(lowerSession).toContain("path=/");
    expect(lowerSession).toContain(`max-age=${SESSION_TTL_SECONDS}`);
    expect(lowerSession).not.toContain("domain=");

    const lowerCsrf = login.csrfHeader.toLowerCase();
    expect(lowerCsrf).not.toContain("httponly");
    expect(lowerCsrf).toContain("secure");
    expect(lowerCsrf).toContain("samesite=lax");
    expect(lowerCsrf).toContain("path=/");
    expect(lowerCsrf).toContain(`max-age=${SESSION_TTL_SECONDS}`);

    const clearedOauth = findSetCookie(login.callback, OAUTH_COOKIE_NAME);
    expect(clearedOauth).toBeTruthy();
    expect(clearedOauth?.toLowerCase()).toContain("max-age=0");

    // Banco: usuário mínimo + hash SHA-256 do token de sessão, nunca o token cru.
    const userRows = await testDb.prepare("SELECT * FROM users").all<Record<string, unknown>>();
    expect(userRows.results).toHaveLength(1);
    const userRow = userRows.results[0];
    expect(Object.keys(userRow ?? {}).sort()).toEqual([
      "avatar_url",
      "created_at",
      "github_id",
      "id",
      "login",
      "name",
      "updated_at",
    ]);
    expect(userRow).toMatchObject({
      github_id: "583231",
      login: "octocat",
      name: "The Octocat",
      avatar_url: "https://avatars.githubusercontent.com/u/583231?v=4",
    });
    expect(JSON.stringify(userRow)).not.toContain("should-not-be-stored@example.com");

    const sessionRows = await testDb
      .prepare("SELECT token_hash, user_id, expires_at FROM sessions")
      .all<{ token_hash: string; user_id: string; expires_at: number }>();
    expect(sessionRows.results).toHaveLength(1);
    expect(sessionRows.results[0]?.token_hash).toBe(await sha256Hex(login.sessionToken));
    expect(sessionRows.results[0]?.token_hash).not.toBe(login.sessionToken);
    expect(sessionRows.results[0]?.user_id).toBe(userRow?.id);
    expect(sessionRows.results[0]?.expires_at).toBeGreaterThanOrEqual(
      before + SESSION_TTL_SECONDS * 1000,
    );
    expect(JSON.stringify(sessionRows.results)).not.toContain(ACCESS_TOKEN);
    expect(JSON.stringify(sessionRows.results)).not.toContain(login.sessionToken);

    // Sessão funciona nas rotas autenticadas.
    const me = await workerFetch("/api/auth/me", {
      headers: { Cookie: buildCookieHeader(login.cookies) },
    });
    expect(me.status).toBe(200);
    const meBody = (await me.json()) as { user: Record<string, unknown> };
    expect(meBody).toEqual({
      user: {
        id: userRow?.id,
        login: "octocat",
        name: "The Octocat",
        avatarUrl: "https://avatars.githubusercontent.com/u/583231?v=4",
      },
    });
    expect(JSON.stringify(meBody)).not.toContain(ACCESS_TOKEN);
    expect(Object.keys(meBody.user).sort()).toEqual(["avatarUrl", "id", "login", "name"]);

    const monitors = await workerFetch("/api/monitors", {
      headers: { Cookie: buildCookieHeader(login.cookies) },
    });
    expect(monitors.status).toBe(200);
    expect(monitors.headers.get("cache-control")).toBe("no-store");
    await expect(monitors.json()).resolves.toEqual({
      monitors: [],
      limits: { perUser: 5, globalActive: 30 },
    });
  });

  it("atualiza o mesmo usuário quando o perfil público muda (sem duplicar conta)", async () => {
    const first = await loginWithMock(DEFAULT_PROFILE);
    vi.restoreAllMocks();

    const second = await loginWithMock({
      ...DEFAULT_PROFILE,
      login: "octocat-renomeado",
      name: null,
    });

    expect(await countRows("users")).toBe(1);
    expect(await countRows("sessions")).toBe(2);

    const secondMe = await workerFetch("/api/auth/me", {
      headers: { Cookie: buildCookieHeader(second.cookies) },
    });
    const secondBody = (await secondMe.json()) as {
      user: { id: string; login: string; name: string | null };
    };
    expect(secondBody.user).toMatchObject({ login: "octocat-renomeado", name: null });

    const firstMe = await workerFetch("/api/auth/me", {
      headers: { Cookie: buildCookieHeader(first.cookies) },
    });
    const firstBody = (await firstMe.json()) as { user: { id: string; login: string } };
    expect(firstBody.user.id).toBe(secondBody.user.id);
    // A sessão antiga continua válida e passa a refletir o perfil atualizado.
    expect(firstBody.user.login).toBe("octocat-renomeado");
  });

  it("rejeita callback sem cookie, com state divergente, cookie adulterado ou expirado", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(() => Promise.reject(new Error("não deveria chamar o GitHub")));

    const noCookie = await workerFetch("/api/auth/github/callback?code=x&state=y");
    expect(noCookie.status).toBe(302);
    expect(noCookie.headers.get("location")).toBe(`${TEST_ORIGIN}/?erro=oauth`);
    expect(findSetCookie(noCookie, SESSION_COOKIE_NAME)).toBeUndefined();

    const start = await startLogin();

    const wrongState = await completeCallback("outro-state-qualquer", start.oauthCookie);
    expect(wrongState.status).toBe(302);
    expect(wrongState.headers.get("location")).toBe(`${TEST_ORIGIN}/?erro=oauth`);
    expect(findSetCookie(wrongState, SESSION_COOKIE_NAME)).toBeUndefined();
    expect(findSetCookie(wrongState, OAUTH_COOKIE_NAME)?.toLowerCase()).toContain("max-age=0");

    const tamperedCookie = `${cookiePair(start.oauthCookie)}x`;
    const tampered = await completeCallback(start.state, tamperedCookie);
    expect(tampered.headers.get("location")).toBe(`${TEST_ORIGIN}/?erro=oauth`);

    const expiredCookieValue = await sealOAuthCookie(TEST_GITHUB_CLIENT_SECRET, {
      state: start.state,
      verifier: "v".repeat(64),
      expiresAt: Date.now() - 1,
    });
    const expired = await workerFetch(
      `/api/auth/github/callback?code=x&state=${encodeURIComponent(start.state)}`,
      {
        headers: {
          "CF-Connecting-IP": "203.0.113.10",
          Cookie: `${OAUTH_COOKIE_NAME}=${expiredCookieValue}`,
        },
      },
    );
    expect(expired.headers.get("location")).toBe(`${TEST_ORIGIN}/?erro=oauth`);

    const accessDenied = await workerFetch(
      `/api/auth/github/callback?error=access_denied&state=${encodeURIComponent(start.state)}`,
      {
        headers: {
          "CF-Connecting-IP": "203.0.113.10",
          Cookie: cookiePair(start.oauthCookie),
        },
      },
    );
    expect(accessDenied.headers.get("location")).toBe(`${TEST_ORIGIN}/?erro=oauth`);

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(await countRows("users")).toBe(0);
    expect(await countRows("sessions")).toBe(0);
  });

  it("trata falha do GitHub sem criar sessão e sem vazar código ou segredo nos logs", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const start = await startLogin();
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response("upstream error", { status: 500 }),
    );

    const callback = await completeCallback(start.state, start.oauthCookie, {
      code: "oauth-code-secret-value",
    });

    expect(callback.status).toBe(302);
    expect(callback.headers.get("location")).toBe(`${TEST_ORIGIN}/?erro=oauth`);
    expect(findSetCookie(callback, SESSION_COOKIE_NAME)).toBeUndefined();
    expect(findSetCookie(callback, OAUTH_COOKIE_NAME)?.toLowerCase()).toContain("max-age=0");
    expect(await countRows("users")).toBe(0);
    expect(await countRows("sessions")).toBe(0);

    expect(consoleSpy).toHaveBeenCalledTimes(1);
    expect(consoleSpy.mock.calls[0]?.[0]).toBe("github_oauth_failed");
    expect(consoleSpy.mock.calls[0]?.[1]).toEqual({ reason: "token_exchange_failed" });
    const logged = JSON.stringify(consoleSpy.mock.calls);
    expect(logged).not.toContain("oauth-code-secret-value");
    expect(logged).not.toContain(TEST_GITHUB_CLIENT_SECRET);
    expect(logged).not.toContain(ACCESS_TOKEN);
  });
});

describe("sessão, autorização e CSRF", () => {
  it("nega rotas protegidas sem sessão e apaga cookie de sessão inválida no /me", async () => {
    const withoutCookie = await workerFetch("/api/monitors");
    expect(withoutCookie.status).toBe(401);
    await expect(withoutCookie.json()).resolves.toEqual({
      error: { code: "unauthorized", message: "Faça login para continuar." },
    });
    expect(withoutCookie.headers.get("cache-control")).toBe("no-store");

    const garbage = await workerFetch("/api/auth/me", {
      headers: { Cookie: `${SESSION_COOKIE_NAME}=token-invalido` },
    });
    expect(garbage.status).toBe(200);
    await expect(garbage.json()).resolves.toEqual({ user: null });
    expect(findSetCookie(garbage, SESSION_COOKIE_NAME)?.toLowerCase()).toContain("max-age=0");

    const expiredLogin = await loginWithMock();
    await testDb
      .prepare("UPDATE sessions SET expires_at = ?")
      .bind(Date.now() - 1000)
      .run();

    const expiredProtected = await workerFetch("/api/monitors", {
      headers: { Cookie: buildCookieHeader(expiredLogin.cookies) },
    });
    expect(expiredProtected.status).toBe(401);
    await expect(expiredProtected.json()).resolves.toEqual({
      error: { code: "unauthorized", message: "Sua sessão expirou. Entre novamente." },
    });

    const expiredMe = await workerFetch("/api/auth/me", {
      headers: { Cookie: buildCookieHeader(expiredLogin.cookies) },
    });
    await expect(expiredMe.json()).resolves.toEqual({ user: null });
  });

  it("logout exige sessão, Origin correto e token CSRF; depois apaga a sessão no D1", async () => {
    const login = await loginWithMock();
    const cookieHeader = buildCookieHeader(login.cookies);

    const noSession = await workerFetch("/api/auth/logout", { method: "POST" });
    expect(noSession.status).toBe(401);

    const noOrigin = await workerFetch("/api/auth/logout", {
      method: "POST",
      headers: { Cookie: cookieHeader },
    });
    expect(noOrigin.status).toBe(403);
    await expect(noOrigin.json()).resolves.toMatchObject({
      error: { code: "origin_not_allowed" },
    });

    const wrongOrigin = await workerFetch("/api/auth/logout", {
      method: "POST",
      headers: {
        Cookie: cookieHeader,
        Origin: "https://malicioso.example",
        [CSRF_HEADER_NAME]: login.csrfToken,
      },
    });
    expect(wrongOrigin.status).toBe(403);
    await expect(wrongOrigin.json()).resolves.toMatchObject({
      error: { code: "origin_not_allowed" },
    });

    const noToken = await workerFetch("/api/auth/logout", {
      method: "POST",
      headers: { Cookie: cookieHeader, Origin: TEST_ORIGIN },
    });
    expect(noToken.status).toBe(403);
    await expect(noToken.json()).resolves.toMatchObject({ error: { code: "csrf_failed" } });

    const wrongToken = await workerFetch("/api/auth/logout", {
      method: "POST",
      headers: {
        Cookie: cookieHeader,
        Origin: TEST_ORIGIN,
        [CSRF_HEADER_NAME]: "token-errado",
      },
    });
    expect(wrongToken.status).toBe(403);
    await expect(wrongToken.json()).resolves.toMatchObject({ error: { code: "csrf_failed" } });

    // Nenhuma das tentativas acima pode ter encerrado a sessão.
    expect(await countRows("sessions")).toBe(1);

    const logout = await workerFetch("/api/auth/logout", {
      method: "POST",
      headers: {
        Cookie: cookieHeader,
        Origin: TEST_ORIGIN,
        [CSRF_HEADER_NAME]: login.csrfToken,
      },
    });
    expect(logout.status).toBe(204);
    expect(await logout.text()).toBe("");
    expect(findSetCookie(logout, SESSION_COOKIE_NAME)?.toLowerCase()).toContain("max-age=0");
    expect(findSetCookie(logout, CSRF_COOKIE_NAME)?.toLowerCase()).toContain("max-age=0");
    expect(await countRows("sessions")).toBe(0);

    const afterLogout = await workerFetch("/api/monitors", {
      headers: { Cookie: cookieHeader },
    });
    expect(afterLogout.status).toBe(401);

    const meAfterLogout = await workerFetch("/api/auth/me", {
      headers: { Cookie: cookieHeader },
    });
    await expect(meAfterLogout.json()).resolves.toEqual({ user: null });
  });

  it("limita tentativas de início de login por IP (hash no D1) com 429 e Retry-After", async () => {
    const ip = "198.51.100.23";

    for (let attempt = 1; attempt <= AUTH_START_RATE_LIMIT; attempt += 1) {
      const response = await workerFetch("/api/auth/github", {
        headers: { "CF-Connecting-IP": ip },
      });
      expect(response.status, `tentativa ${attempt}`).toBe(302);
    }

    const blocked = await workerFetch("/api/auth/github", {
      headers: { "CF-Connecting-IP": ip },
    });
    expect(blocked.status).toBe(429);
    const retryAfter = Number(blocked.headers.get("retry-after"));
    expect(Number.isInteger(retryAfter)).toBe(true);
    expect(retryAfter).toBeGreaterThan(0);
    expect(retryAfter).toBeLessThanOrEqual(600);
    await expect(blocked.json()).resolves.toEqual({
      error: {
        code: "rate_limited",
        message: "Muitas tentativas. Aguarde alguns minutos e tente novamente.",
      },
    });

    // Outro IP não é afetado pela janela do primeiro.
    const otherIp = await workerFetch("/api/auth/github", {
      headers: { "CF-Connecting-IP": "198.51.100.24" },
    });
    expect(otherIp.status).toBe(302);

    const rows = await testDb
      .prepare("SELECT key, count FROM rate_limits ORDER BY key")
      .all<{ key: string; count: number }>();
    expect(rows.results).toHaveLength(2);
    expect(rows.results.some((row) => row.key.includes(ip))).toBe(false);
    const expectedKey = `auth:start:ip:${await sha256Hex(ip)}`;
    expect(rows.results.find((row) => row.key === expectedKey)?.count).toBe(
      AUTH_START_RATE_LIMIT + 1,
    );
    expect(getSetCookieHeaders(blocked)).toEqual([]);
  });
});
