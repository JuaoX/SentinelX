import { ApiError } from "./errors";

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1"]);

export function normalizeAppOrigin(rawOrigin: string | undefined): string | null {
  if (!rawOrigin) {
    return null;
  }

  try {
    const url = new URL(rawOrigin);
    if (url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
      return null;
    }

    const isLoopbackHttp = url.protocol === "http:" && LOOPBACK_HOSTS.has(url.hostname);
    if (url.protocol !== "https:" && !isLoopbackHttp) {
      return null;
    }

    return url.origin;
  } catch {
    return null;
  }
}

export function requireAppOrigin(env: Env): string {
  const origin = normalizeAppOrigin(env.APP_ORIGIN);
  if (!origin) {
    throw new ApiError(500, "server_misconfigured", "Configuração do servidor incompleta.");
  }
  return origin;
}

/**
 * O Worker implantado recebe o IP real em `CF-Connecting-IP`. Em desenvolvimento
 * local o header pode não existir; usamos "local" apenas como fallback.
 */
export function getClientIp(request: Request): string {
  const header = request.headers.get("CF-Connecting-IP")?.trim();
  if (header && /^[0-9a-fA-F:.]{2,45}$/u.test(header)) {
    return header;
  }
  return "local";
}

export function isMutatingMethod(method: string): boolean {
  return method === "POST" || method === "PUT" || method === "PATCH" || method === "DELETE";
}
