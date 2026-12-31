import { MONITOR_SLUG_LENGTH } from "@/shared/constants";

/** Base32 minúsculo (sem caracteres ambíguos e sem padding). */
const SLUG_ALPHABET = "abcdefghijklmnopqrstuvwxyz234567";

/**
 * Gera um slug aleatório de 12 caracteres (60 bits). Como o alfabeto tem 32
 * símbolos, `byte % 32` é uniforme. `randomBytes` existe apenas para testes.
 */
export function generateMonitorSlug(randomBytes?: Uint8Array): string {
  const bytes = randomBytes ?? crypto.getRandomValues(new Uint8Array(MONITOR_SLUG_LENGTH));
  if (bytes.length < MONITOR_SLUG_LENGTH) {
    throw new Error("Not enough random bytes for a monitor slug");
  }

  let slug = "";
  for (let index = 0; index < MONITOR_SLUG_LENGTH; index += 1) {
    const byte = bytes[index] ?? 0;
    slug += SLUG_ALPHABET[byte % SLUG_ALPHABET.length];
  }
  return slug;
}
