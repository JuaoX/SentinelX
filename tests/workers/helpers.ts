import { env, exports } from "cloudflare:workers";

import { createDb } from "@/server/db/client";
import { createSession } from "@/server/services/auth/session";
import {
  CSRF_COOKIE_NAME,
  CSRF_HEADER_NAME,
  SESSION_COOKIE_NAME,
  SESSION_TTL_MS,
} from "@/shared/constants";

export const TEST_ORIGIN = "https://sentinelx.test";
export const testBindings = env as unknown as Env;
export const testDb = testBindings.DB;
export const TEST_GITHUB_CLIENT_SECRET = testBindings.GITHUB_CLIENT_SECRET;

// O tipo gerado de `exports` depende de `Cloudflare.GlobalProps.mainModule`; nos testes
// chamamos o handler default diretamente (mesmo isolate), como recomenda o plugin.
const workerExports = exports as unknown as {
  default: { fetch(request: Request): Promise<Response> };
};

export interface WorkerFetchOptions {
  method?: string;
  headers?: HeadersInit;
  body?: string;
}

/** Chama o Worker pelo export default, como em produção, sem passar pelo cache de assets. */
export async function workerFetch(
  path: string,
  options: WorkerFetchOptions = {},
): Promise<Response> {
  const headers = new Headers(options.headers);
  if (!headers.has("CF-Connecting-IP")) {
    headers.set("CF-Connecting-IP", "203.0.113.10");
  }

  return workerExports.default.fetch(
    new Request(`${TEST_ORIGIN}${path}`, {
      method: options.method ?? "GET",
      headers,
      body: options.body,
      redirect: "manual",
    }),
  );
}

/** Extrai todos os pares `nome=valor` dos cabeçalhos Set-Cookie de uma resposta. */
export function getSetCookieHeaders(response: Response): string[] {
  return response.headers.getSetCookie();
}

export function findSetCookie(response: Response, name: string): string | undefined {
  return getSetCookieHeaders(response).find((cookie) => cookie.startsWith(`${name}=`));
}

export function cookiePair(setCookie: string): string {
  return setCookie.split(";", 1)[0] ?? "";
}

export function buildCookieHeader(cookies: Record<string, string>): string {
  return Object.entries(cookies)
    .map(([name, value]) => `${name}=${value}`)
    .join("; ");
}

export function extractCookieValue(setCookie: string, name: string): string {
  const pair = cookiePair(setCookie);
  const prefix = `${name}=`;
  if (!pair.startsWith(prefix)) {
    throw new Error(`Set-Cookie não contém ${name}`);
  }
  return pair.slice(prefix.length);
}

let userCounter = 0;

export async function insertUser(
  db: D1Database = testDb,
  overrides: { id?: string; githubId?: string; login?: string } = {},
): Promise<{ id: string; githubId: string; login: string }> {
  userCounter += 1;
  const id = overrides.id ?? crypto.randomUUID();
  const githubId = overrides.githubId ?? `gh-${crypto.randomUUID()}`;
  const login = overrides.login ?? `user-${userCounter}`;
  const now = Date.now();

  await db
    .prepare(
      "INSERT INTO users (id, github_id, login, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
    )
    .bind(id, githubId, login, now, now)
    .run();

  return { id, githubId, login };
}

export interface TestAuth {
  user: { id: string; githubId: string; login: string };
  csrfToken: string;
  /** Cabeçalhos para rotas de leitura autenticadas. */
  headers: Record<string, string>;
  /** Cabeçalhos para rotas de escrita: sessão + Origin + token CSRF. */
  writeHeaders: Record<string, string>;
}

/** Cria usuário e sessão reais no D1 de teste, com cookies/CSRF prontos para as rotas. */
export async function createAuthUser(
  db: D1Database = testDb,
  overrides: { login?: string } = {},
): Promise<TestAuth> {
  const user = await insertUser(db, overrides);
  const session = await createSession(createDb(db), user.id, Date.now(), SESSION_TTL_MS);
  const cookies = {
    [SESSION_COOKIE_NAME]: session.token,
    [CSRF_COOKIE_NAME]: session.csrfToken,
  };
  const cookieHeader = buildCookieHeader(cookies);

  return {
    user,
    csrfToken: session.csrfToken,
    headers: { Cookie: cookieHeader },
    writeHeaders: {
      Cookie: cookieHeader,
      Origin: TEST_ORIGIN,
      [CSRF_HEADER_NAME]: session.csrfToken,
    },
  };
}

let monitorCounter = 0;

export interface InsertMonitorOptions {
  paused?: boolean;
  url?: string;
  nextCheckAt?: number | null;
  consecutiveFailures?: number;
  firstFailureAt?: number | null;
  now?: number;
}

export async function insertMonitor(
  db: D1Database,
  userId: string,
  options: InsertMonitorOptions = {},
): Promise<string> {
  monitorCounter += 1;
  const id = crypto.randomUUID();
  const now = options.now ?? Date.now();
  await db
    .prepare(
      `INSERT INTO monitors
         (id, user_id, name, url, slug, is_paused, paused_at, next_check_at,
          consecutive_failures, first_failure_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      id,
      userId,
      `Monitor ${monitorCounter}`,
      options.url ?? `https://example-${monitorCounter}.com`,
      `slug-${monitorCounter}-${crypto.randomUUID().slice(0, 8)}`,
      options.paused ? 1 : 0,
      options.paused ? now : null,
      options.nextCheckAt ?? null,
      options.consecutiveFailures ?? 0,
      options.firstFailureAt ?? null,
      now,
      now,
    )
    .run();
  return id;
}
