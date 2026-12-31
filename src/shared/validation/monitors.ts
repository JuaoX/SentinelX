/**
 * Validações puras de entrada de monitores, compartilhadas entre cliente (Zod)
 * e servidor (serviços). Nada aqui faz I/O.
 */
export interface ValidationResult {
  ok: boolean;
  message?: string;
}

export type UrlValidationResult = { ok: true; url: string } | { ok: false; message: string };

export const MAX_MONITOR_NAME_LENGTH = 80;
export const MAX_MONITOR_URL_LENGTH = 2048;
export const MAX_WEBHOOK_URL_LENGTH = 512;

const IPV4_LITERAL = /^\d{1,3}(?:\.\d{1,3}){3}$/u;
const DOMAIN_NAME =
  /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?))+$/u;
const DISCORD_WEBHOOK_PATH = /^\/api\/webhooks\/(\d+)\/([A-Za-z0-9._-]+)$/u;

const LOCAL_HOSTNAMES = new Set(["localhost", "localhost.localdomain"]);

/** Identifica IP literal (IPv4 ou IPv6 entre colchetes) sem fazer resolução DNS. */
export function isIpLiteralHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host.startsWith("[") || host.includes(":") || IPV4_LITERAL.test(host);
}

/** Hosts que nunca podem ser monitorados (locais ou IP literal). */
export function isForbiddenMonitorHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/u, "");
  return (
    isIpLiteralHost(host) ||
    LOCAL_HOSTNAMES.has(host) ||
    host.endsWith(".localhost") ||
    host.endsWith(".local")
  );
}

/**
 * Valida e normaliza a URL monitorada.
 *
 * Regras do produto: somente http/https, portas padrão, sem usuário/senha,
 * domínio público com pelo menos um ponto e sem IP literal. A fragmentação
 * (`#...`) é descartada porque nunca chega ao servidor.
 */
export function validateMonitorUrl(raw: string): UrlValidationResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, message: "Informe a URL do site." };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, message: "Informe uma URL válida, começando com http:// ou https://." };
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { ok: false, message: "Use uma URL http:// ou https://." };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, message: "A URL não pode conter usuário ou senha." };
  }

  // O parser de URL já remove portas padrão (80 em http, 443 em https).
  if (parsed.port !== "") {
    return { ok: false, message: "Use as portas padrão: 80 para http ou 443 para https." };
  }

  const host = parsed.hostname.toLowerCase();
  if (!host) {
    return {
      ok: false,
      message: "Informe um domínio válido, com pelo menos um ponto (ex.: exemplo.com.br).",
    };
  }

  if (isForbiddenMonitorHost(host)) {
    if (isIpLiteralHost(host)) {
      return { ok: false, message: "Informe um domínio, não um endereço IP." };
    }
    return { ok: false, message: "Endereços locais não podem ser monitorados." };
  }

  if (!host.includes(".")) {
    return {
      ok: false,
      message: "Informe um domínio válido, com pelo menos um ponto (ex.: exemplo.com.br).",
    };
  }

  if (!DOMAIN_NAME.test(host)) {
    return { ok: false, message: "O domínio da URL contém caracteres inválidos." };
  }

  parsed.hash = "";
  return { ok: true, url: parsed.toString() };
}

/**
 * Valida um webhook oficial do Discord.
 *
 * Somente `https://discord.com/api/webhooks/<id>/<token>`, sem query string,
 * âncora, porta alternativa ou redirecionamentos. O caminho é preservado como
 * enviado (tokens diferenciam maiúsculas de minúsculas).
 */
export function validateDiscordWebhookUrl(raw: string): UrlValidationResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, message: "Informe uma URL de webhook do Discord." };
  }

  const genericError =
    "Use a URL de um webhook do Discord: https://discord.com/api/webhooks/<id>/<token>.";

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, message: "Informe uma URL de webhook do Discord válida." };
  }

  if (parsed.protocol !== "https:" || parsed.hostname.toLowerCase() !== "discord.com") {
    return { ok: false, message: genericError };
  }

  if (parsed.username || parsed.password || parsed.port !== "") {
    return { ok: false, message: genericError };
  }

  if (parsed.search || parsed.hash) {
    return {
      ok: false,
      message: "A URL do webhook não pode conter parâmetros de consulta nem âncora.",
    };
  }

  if (!DISCORD_WEBHOOK_PATH.test(parsed.pathname)) {
    return { ok: false, message: genericError };
  }

  return { ok: true, url: `https://discord.com${parsed.pathname}` };
}
