/**
 * Validações puras de entrada de monitores, compartilhadas entre cliente (Zod)
 * e servidor (serviços). Nada aqui faz I/O.
 */
export interface ValidationResult {
  ok: boolean;
  message?: string;
}

export type UrlValidationResult = { ok: true; url: string } | { ok: false; message: string };

export type IpAddressCategory =
  | "public"
  | "private"
  | "loopback"
  | "link_local"
  | "cgnat"
  | "multicast"
  | "documentation"
  | "benchmark"
  | "reserved"
  | "unspecified"
  | "invalid";

export const MAX_MONITOR_NAME_LENGTH = 80;
export const MAX_MONITOR_URL_LENGTH = 2048;
export const MAX_WEBHOOK_URL_LENGTH = 512;

const IPV4_LITERAL = /^\d{1,3}(?:\.\d{1,3}){3}$/u;
const DOMAIN_NAME =
  /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?))+$/u;
const DISCORD_WEBHOOK_PATH = /^\/api\/webhooks\/(\d+)\/([A-Za-z0-9._-]+)$/u;
const HEX_GROUP = /^[0-9a-f]{1,4}$/u;

function hasControlCharacters(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

const LOCAL_HOSTNAMES = new Set(["localhost", "localhost.localdomain"]);

/** Sufixos reservados para redes locais/internas, bloqueados por padrão. */
const FORBIDDEN_HOST_SUFFIXES = [
  "localhost",
  "local",
  "internal",
  "home.arpa",
  "lan",
  "localdomain",
  "intranet",
  "corp",
  "private",
] as const;

/** Nomes de metadados de nuvem conhecidos (alguns já cobertos por `.internal`). */
const METADATA_HOSTNAMES = new Set([
  "metadata",
  "metadata.goog",
  "metadata.google.internal",
  "metadata.azure.internal",
  "metadata.oraclecloud.internal",
  "instance-data",
  "instance-data.ec2.internal",
]);

function parseIpv4(address: string): number[] | null {
  if (!IPV4_LITERAL.test(address)) {
    return null;
  }

  const octets = address.split(".").map(Number);
  if (octets.some((octet) => !Number.isInteger(octet) || octet < 0 || octet > 255)) {
    return null;
  }
  return octets;
}

function parseIpv6(address: string): number[] | null {
  let input = address.toLowerCase();
  if (input.startsWith("[") && input.endsWith("]")) {
    input = input.slice(1, -1);
  }
  if (!input || input.includes("%")) {
    return null;
  }

  // Converte um IPv4 final (ex.: ::ffff:127.0.0.1) em dois grupos hexadecimais.
  const lastColon = input.lastIndexOf(":");
  const tail = lastColon === -1 ? input : input.slice(lastColon + 1);
  if (tail.includes(".")) {
    const octets = parseIpv4(tail);
    if (!octets) {
      return null;
    }
    const high = ((octets[0] ?? 0) << 8) | (octets[1] ?? 0);
    const low = ((octets[2] ?? 0) << 8) | (octets[3] ?? 0);
    input = `${input.slice(0, lastColon + 1)}${high.toString(16)}:${low.toString(16)}`;
  }

  const doubleColon = input.indexOf("::");
  if (doubleColon !== -1 && doubleColon !== input.lastIndexOf("::")) {
    return null;
  }

  let groups: string[];
  if (doubleColon === -1) {
    groups = input.split(":");
    if (groups.length !== 8 || groups.some((group) => !HEX_GROUP.test(group))) {
      return null;
    }
  } else {
    const left = input.slice(0, doubleColon);
    const right = input.slice(doubleColon + 2);
    const leftGroups = left === "" ? [] : left.split(":");
    const rightGroups = right === "" ? [] : right.split(":");
    if (
      leftGroups.some((group) => !HEX_GROUP.test(group)) ||
      rightGroups.some((group) => !HEX_GROUP.test(group))
    ) {
      return null;
    }
    const missing = 8 - leftGroups.length - rightGroups.length;
    if (missing < 1) {
      return null;
    }
    groups = [...leftGroups, ...Array.from({ length: missing }, () => "0"), ...rightGroups];
  }

  return groups.map((group) => Number.parseInt(group, 16));
}

function classifyIpv4(octets: number[]): IpAddressCategory {
  const [a = 0, b = 0, c = 0] = octets;

  if (a === 0) {
    return "unspecified";
  }
  if (a === 10) {
    return "private";
  }
  if (a === 100 && b >= 64 && b <= 127) {
    return "cgnat";
  }
  if (a === 127) {
    return "loopback";
  }
  if (a === 169 && b === 254) {
    return "link_local";
  }
  if (a === 172 && b >= 16 && b <= 31) {
    return "private";
  }
  if (a === 192 && b === 168) {
    return "private";
  }
  if (
    (a === 192 && b === 0 && c === 2) ||
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113)
  ) {
    return "documentation";
  }
  if (a === 198 && (b === 18 || b === 19)) {
    return "benchmark";
  }
  if (a === 192 && b === 0 && c === 0) {
    return "reserved";
  }
  if (a === 192 && b === 88 && c === 99) {
    return "reserved";
  }
  if (a >= 224 && a <= 239) {
    return "multicast";
  }
  if (a >= 240) {
    return "reserved";
  }
  return "public";
}

function octetsFromGroups(high: number, low: number): number[] {
  return [(high >> 8) & 0xff, high & 0xff, (low >> 8) & 0xff, low & 0xff];
}

function classifyIpv6(groups: number[]): IpAddressCategory {
  const [g0 = 0, g1 = 0, g2 = 0, g3 = 0, g4 = 0, g5 = 0, g6 = 0, g7 = 0] = groups;

  // IPv4 mapeado (::ffff:a.b.c.d) e IPv4 compatível (::a.b.c.d).
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0) {
    if (g5 === 0xffff) {
      return classifyIpv4(octetsFromGroups(g6, g7));
    }
    if (g5 === 0) {
      if (g6 === 0 && g7 === 0) {
        return "unspecified";
      }
      if (g6 === 0 && g7 === 1) {
        return "loopback";
      }
      return classifyIpv4(octetsFromGroups(g6, g7));
    }
  }

  // NAT64 bem conhecido (64:ff9b::/96): classifica pelo IPv4 embutido.
  if (g0 === 0x0064 && g1 === 0xff9b && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0) {
    return classifyIpv4(octetsFromGroups(g6, g7));
  }

  // 6to4 (2002::/16): nunca é um destino público direto seguro.
  if (g0 === 0x2002) {
    const embedded = classifyIpv4(octetsFromGroups(g1, g2));
    return embedded === "public" ? "reserved" : embedded;
  }

  // Documentação (2001:db8::/32 e 3fff::/20) e benchmark (2001:2::/48).
  if (g0 === 0x2001 && g1 === 0x0db8) {
    return "documentation";
  }
  if (g0 === 0x3fff && g1 <= 0x0fff) {
    return "documentation";
  }
  if (g0 === 0x2001 && g1 === 0x0002 && g2 === 0) {
    return "benchmark";
  }

  // 2001::/23 (Teredo, ORCHID, protocolos IETF etc.) e 100::/64 (descarte).
  if (g0 === 0x2001 && g1 <= 0x01ff) {
    return "reserved";
  }
  if (g0 === 0x0100 && g1 === 0 && g2 === 0 && g3 === 0) {
    return "reserved";
  }

  // ULA (fc00::/7), link-local (fe80::/10), site-local obsoleto (fec0::/10).
  if ((g0 & 0xfe00) === 0xfc00) {
    return "private";
  }
  if ((g0 & 0xffc0) === 0xfe80) {
    return "link_local";
  }
  if ((g0 & 0xffc0) === 0xfec0) {
    return "private";
  }
  if ((g0 & 0xff00) === 0xff00) {
    return "multicast";
  }

  // Somente unicast global (2000::/3) pode ser público.
  if ((g0 & 0xe000) === 0x2000) {
    return "public";
  }
  return "reserved";
}

/**
 * Classifica um endereço IPv4 ou IPv6 literal sem fazer resolução DNS.
 * Qualquer valor que não seja um IP público retorna uma categoria bloqueada
 * (ou `invalid` quando não é um IP).
 */
export function classifyIpAddress(address: string): IpAddressCategory {
  const value = address.trim();
  if (!value) {
    return "invalid";
  }

  if (!value.includes(":")) {
    const octets = parseIpv4(value);
    return octets ? classifyIpv4(octets) : "invalid";
  }

  const groups = parseIpv6(value);
  return groups ? classifyIpv6(groups) : "invalid";
}

/** `true` para qualquer IP que não seja roteável publicamente na internet. */
export function isBlockedIpAddress(address: string): boolean {
  return classifyIpAddress(address) !== "public";
}

/** Identifica IP literal (IPv4 ou IPv6 entre colchetes) sem fazer resolução DNS. */
export function isIpLiteralHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host.startsWith("[") || host.includes(":") || IPV4_LITERAL.test(host);
}

/** Hosts que nunca podem ser monitorados (locais, metadados ou IP literal). */
export function isForbiddenMonitorHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/u, "");
  if (isIpLiteralHost(host)) {
    return true;
  }
  if (LOCAL_HOSTNAMES.has(host) || METADATA_HOSTNAMES.has(host)) {
    return true;
  }
  return FORBIDDEN_HOST_SUFFIXES.some((suffix) => host === suffix || host.endsWith(`.${suffix}`));
}

/**
 * Valida e normaliza a URL monitorada.
 *
 * Regras do produto: somente http/https, portas padrão, sem usuário/senha,
 * domínio público com pelo menos um ponto, sem IP literal, sem caracteres de
 * controle e com até 2048 caracteres. O ponto final do hostname é removido e
 * a fragmentação (`#...`) é descartada porque nunca chega ao servidor.
 */
export function validateMonitorUrl(raw: string): UrlValidationResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, message: "Informe a URL do site." };
  }

  if (trimmed.length > MAX_MONITOR_URL_LENGTH) {
    return { ok: false, message: "A URL pode ter no máximo 2048 caracteres." };
  }

  if (hasControlCharacters(trimmed)) {
    return { ok: false, message: "A URL contém caracteres inválidos." };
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

  let host = parsed.hostname.toLowerCase();
  if (host.endsWith(".")) {
    host = host.slice(0, -1);
  }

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

  parsed.hostname = host;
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
