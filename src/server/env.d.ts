// Variáveis fornecidas em runtime por `.dev.vars` (local), secrets do Worker (produção)
// ou bindings do Miniflare (testes). O `DB` vem do `wrangler types` em worker-configuration.d.ts.
interface SentinelXRuntimeEnv {
  /** Origem pública do app, ex.: `https://sentinelx.exemplo.workers.dev` (sem barra final). */
  APP_ORIGIN: string;
  GITHUB_CLIENT_ID: string;
  GITHUB_CLIENT_SECRET: string;
  /** Chave AES-256 em base64 usada para criptografar webhooks do Discord. */
  WEBHOOK_ENCRYPTION_KEY: string;
}

interface Env extends SentinelXRuntimeEnv {}

declare namespace Cloudflare {
  interface Env extends SentinelXRuntimeEnv {}
}
