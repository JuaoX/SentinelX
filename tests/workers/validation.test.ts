import { describe, expect, it } from "vitest";

import { generateMonitorSlug } from "@/server/services/monitors/slug";
import { decryptWebhookUrl, encryptWebhookUrl } from "@/server/services/monitors/webhook";
import { validateDiscordWebhookUrl, validateMonitorUrl } from "@/shared/validation/monitors";

import { testBindings } from "./helpers";

describe("validação pura de URL monitorada", () => {
  it("aceita http/https com domínio público e normaliza a URL", () => {
    expect(validateMonitorUrl("https://Example.com/status?x=1#topo")).toEqual({
      ok: true,
      url: "https://example.com/status?x=1",
    });
    expect(validateMonitorUrl("  http://example.com.br:80  ")).toEqual({
      ok: true,
      url: "http://example.com.br/",
    });
    expect(validateMonitorUrl("https://sub.exemplo.com:443/a/b")).toEqual({
      ok: true,
      url: "https://sub.exemplo.com/a/b",
    });
  });

  it.each([
    ["", /Informe a URL/],
    ["não é url", /URL válida/],
    ["ftp://example.com", /http:\/\/ ou https:\/\//],
    ["javascript:alert(1)", /http:\/\/ ou https:\/\//],
    ["https://user:senha@example.com", /usuário ou senha/],
    ["https://example.com:8443", /portas padrão/],
    ["http://example.com:443", /portas padrão/],
    ["http://localhost", /locais/],
    ["http://localhost.", /locais/],
    ["http://localhost.:3000", /portas padrão/],
    ["http://localhost:80", /locais/],
    ["http://app.localhost", /locais/],
    ["http://intranet.local", /locais/],
    ["http://127.0.0.1", /endereço IP/],
    ["http://[::1]", /endereço IP/],
    ["http://2130706433", /endereço IP/],
    ["http://0x7f.0.0.1", /endereço IP/],
    ["https://intranet", /pelo menos um ponto/],
    ["https://exa_mple.com", /caracteres inválidos/],
  ])("rejeita %j com mensagem adequada", (input, expected) => {
    const result = validateMonitorUrl(input);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.message).toMatch(expected);
    }
  });
});

describe("validação pura de webhook do Discord", () => {
  const valid = "https://discord.com/api/webhooks/123456789012345678/AbCd_ef-123.xyz";

  it("aceita somente o webhook oficial e preserva o token como enviado", () => {
    expect(validateDiscordWebhookUrl(`  ${valid}  `)).toEqual({ ok: true, url: valid });
  });

  it.each([
    "",
    "http://discord.com/api/webhooks/123/abc",
    "https://discordapp.com/api/webhooks/123/abc",
    "https://discord.com.evil.example/api/webhooks/123/abc",
    "https://user@discord.com/api/webhooks/123/abc",
    "https://discord.com:8443/api/webhooks/123/abc",
    "https://discord.com/api/webhooks/123/abc?wait=true",
    "https://discord.com/api/webhooks/123/abc#frag",
    "https://discord.com/api/webhooks/abc/def",
    "https://discord.com/api/webhooks/123/abc/extra",
    "https://discord.com/api/webhooks/123/abc/",
    "https://discord.com/api/v10/webhooks/123/abc",
  ])("rejeita %j", (input) => {
    expect(validateDiscordWebhookUrl(input).ok).toBe(false);
  });
});

describe("slug e criptografia de webhook", () => {
  it("gera slug de 12 caracteres base32 minúsculo e determinístico com bytes injetados", () => {
    const bytes = Uint8Array.from({ length: 12 }, (_, index) => index);
    const slug = generateMonitorSlug(bytes);
    expect(slug).toHaveLength(12);
    expect(slug).toMatch(/^[a-z2-7]{12}$/u);
    expect(slug).toBe(generateMonitorSlug(bytes));
    expect(generateMonitorSlug()).not.toBe(generateMonitorSlug());
    expect(() => generateMonitorSlug(new Uint8Array(3))).toThrow(/random bytes/);
  });

  it("criptografa o webhook em AES-GCM e só descriptografa com a chave certa", async () => {
    const secret = testBindings.WEBHOOK_ENCRYPTION_KEY;
    const webhook = "https://discord.com/api/webhooks/987654321/TokenSecreto_123";

    const encrypted = await encryptWebhookUrl(secret, webhook);
    expect(encrypted.startsWith("v1.")).toBe(true);
    expect(encrypted).not.toContain("TokenSecreto_123");
    expect(encrypted).not.toContain("discord.com");

    await expect(decryptWebhookUrl(secret, encrypted)).resolves.toBe(webhook);
    await expect(decryptWebhookUrl("outra-chave", encrypted)).resolves.toBeNull();
    await expect(decryptWebhookUrl(secret, `${encrypted}x`)).resolves.toBeNull();
    await expect(decryptWebhookUrl(secret, "lixo")).resolves.toBeNull();

    await expect(encryptWebhookUrl(secret, "https://example.com/webhook")).rejects.toThrow(
      /Invalid Discord webhook URL/,
    );
  });
});
