const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }

  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/u, "");
}

export function base64UrlToBytes(value: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]+$/u.test(value)) {
    return null;
  }

  try {
    const padded = value
      .replace(/-/g, "+")
      .replace(/_/g, "/")
      .padEnd(Math.ceil(value.length / 4) * 4, "=");
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return bytes;
  } catch {
    return null;
  }
}

export function randomToken(byteLength = 32): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return bytesToBase64Url(bytes);
}

export async function sha256Base64Url(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return bytesToBase64Url(new Uint8Array(digest));
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Compara duas strings sem encerrar cedo (para tokens de tamanho fixo/pequeno). */
export function timingSafeEqualStrings(left: string, right: string): boolean {
  const leftBytes = encoder.encode(left);
  const rightBytes = encoder.encode(right);
  let difference = leftBytes.length ^ rightBytes.length;
  const length = Math.max(leftBytes.length, rightBytes.length);

  for (let index = 0; index < length; index += 1) {
    difference = (difference | ((leftBytes[index] ?? 0) ^ (rightBytes[index] ?? 0))) >>> 0;
  }

  return difference === 0;
}

export async function createPkcePair(): Promise<{ verifier: string; challenge: string }> {
  const verifier = randomToken(64);
  const challenge = await sha256Base64Url(verifier);
  return { verifier, challenge };
}

/** Deriva uma chave AES-GCM de 256 bits a partir de um segredo, com domínio separado por finalidade. */
async function deriveAesKey(secret: string, purpose: string): Promise<CryptoKey> {
  if (!secret) {
    throw new Error("Missing secret for encryption");
  }

  const baseKey = await crypto.subtle.importKey("raw", encoder.encode(secret), "HKDF", false, [
    "deriveKey",
  ]);

  return crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: encoder.encode("sentinelx:v1"),
      info: encoder.encode(purpose),
    },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

/** Criptografa um valor JSON com AES-256-GCM. Formato: `v1.<iv>.<ciphertext>`. */
export async function encryptJson(
  secret: string,
  purpose: string,
  value: unknown,
): Promise<string> {
  const key = await deriveAesKey(secret, purpose);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = encoder.encode(JSON.stringify(value));
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plaintext);
  return `v1.${bytesToBase64Url(iv)}.${bytesToBase64Url(new Uint8Array(ciphertext))}`;
}

/**
 * Descriptografa e valida o conteúdo. Qualquer token adulterado, versão desconhecida,
 * segredo errado ou JSON inválido resulta em `null` (nunca lança para o chamador).
 */
export async function decryptJson<T>(
  secret: string,
  purpose: string,
  token: string,
  schema: { safeParse(input: unknown): { success: true; data: T } | { success: false } },
): Promise<T | null> {
  try {
    const parts = token.split(".");
    if (parts.length !== 3 || parts[0] !== "v1") {
      return null;
    }

    const iv = base64UrlToBytes(parts[1] ?? "");
    const ciphertext = base64UrlToBytes(parts[2] ?? "");
    if (!iv || iv.length !== 12 || !ciphertext || ciphertext.length < 16) {
      return null;
    }

    const key = await deriveAesKey(secret, purpose);
    const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ciphertext);
    const parsed: unknown = JSON.parse(decoder.decode(plaintext));
    const result = schema.safeParse(parsed);
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}
