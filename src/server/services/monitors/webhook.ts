import { z } from "zod";

import { decryptJson, encryptJson } from "../../lib/crypto";
import { validateDiscordWebhookUrl } from "@/shared/validation/monitors";

const WEBHOOK_ENCRYPTION_PURPOSE = "discord-webhook";
const webhookPayloadSchema = z.object({ url: z.string() });

/** Criptografa a URL do webhook com AES-256-GCM usando o segredo do Worker. */
export async function encryptWebhookUrl(secret: string, rawUrl: string): Promise<string> {
  const result = validateDiscordWebhookUrl(rawUrl);
  if (!result.ok) {
    throw new Error("Invalid Discord webhook URL");
  }

  return encryptJson(secret, WEBHOOK_ENCRYPTION_PURPOSE, { url: result.url });
}

/** Descriptografa e revalida a URL. Qualquer token inválido resulta em `null`. */
export async function decryptWebhookUrl(secret: string, encrypted: string): Promise<string | null> {
  const payload = await decryptJson(
    secret,
    WEBHOOK_ENCRYPTION_PURPOSE,
    encrypted,
    webhookPayloadSchema,
  );
  if (!payload) {
    return null;
  }

  const result = validateDiscordWebhookUrl(payload.url);
  return result.ok ? result.url : null;
}
