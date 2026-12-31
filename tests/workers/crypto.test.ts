import { describe, expect, it } from "vitest";
import { z } from "zod";

import {
  base64UrlToBytes,
  bytesToBase64Url,
  createPkcePair,
  decryptJson,
  encryptJson,
  randomToken,
  sha256Base64Url,
  timingSafeEqualStrings,
} from "@/server/lib/crypto";

const payloadSchema = z.object({ message: z.string(), count: z.number().int() });

describe("utilitários de criptografia", () => {
  it("faz round-trip de base64url e gera tokens aleatórios distintos", () => {
    const bytes = new Uint8Array([0, 1, 2, 250, 251, 252, 253, 254, 255]);
    const encoded = bytesToBase64Url(bytes);
    expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/u);
    expect(base64UrlToBytes(encoded)).toEqual(bytes);
    expect(base64UrlToBytes("não-é-base64url")).toBeNull();

    const first = randomToken(32);
    const second = randomToken(32);
    expect(first).not.toBe(second);
    expect(first).toHaveLength(43);
  });

  it("gera PKCE S256 compatível com o desafio", async () => {
    const { verifier, challenge } = await createPkcePair();
    expect(verifier).toMatch(/^[A-Za-z0-9_-]{86}$/u);
    expect(challenge).toHaveLength(43);
    expect(await sha256Base64Url(verifier)).toBe(challenge);
  });

  it("compara strings em tempo constante sem confundir prefixos", () => {
    expect(timingSafeEqualStrings("abc", "abc")).toBe(true);
    expect(timingSafeEqualStrings("abc", "abd")).toBe(false);
    expect(timingSafeEqualStrings("abc", "abcd")).toBe(false);
    expect(timingSafeEqualStrings("", "")).toBe(true);
  });

  it("criptografa e descriptografa JSON com AES-GCM e finalidade separada", async () => {
    const secret = "segredo-de-teste-para-aes-gcm";
    const value = { message: "olá", count: 3 };
    const token = await encryptJson(secret, "purpose-a", value);
    expect(token.startsWith("v1.")).toBe(true);

    await expect(decryptJson(secret, "purpose-a", token, payloadSchema)).resolves.toEqual(value);
    await expect(decryptJson(secret, "purpose-b", token, payloadSchema)).resolves.toBeNull();
    await expect(
      decryptJson("outro-segredo", "purpose-a", token, payloadSchema),
    ).resolves.toBeNull();

    // Adultera um byte real do ciphertext (mexer só no último caractere base64url
    // pode alterar apenas bits de padding e manter os bytes idênticos).
    const [version, iv, ciphertext] = token.split(".");
    const ciphertextBytes = base64UrlToBytes(ciphertext ?? "");
    expect(ciphertextBytes).not.toBeNull();
    const tamperedBytes = new Uint8Array(ciphertextBytes ?? []);
    tamperedBytes[0] = (tamperedBytes[0] ?? 0) ^ 0xff;
    const tampered = `${version}.${iv}.${bytesToBase64Url(tamperedBytes)}`;
    await expect(decryptJson(secret, "purpose-a", tampered, payloadSchema)).resolves.toBeNull();
    await expect(decryptJson(secret, "purpose-a", "lixo", payloadSchema)).resolves.toBeNull();
  });

  it("rejeita payload que não corresponde ao schema esperado", async () => {
    const secret = "segredo-de-teste";
    const token = await encryptJson(secret, "purpose", { message: 123 });
    await expect(decryptJson(secret, "purpose", token, payloadSchema)).resolves.toBeNull();
  });
});
