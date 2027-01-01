import { bindings, defineConfig, triggers } from "cf/config";

/**
 * Configuração do Worker lida pelo plugin do Vite e pelo CLI `cf`.
 * O `wrangler.jsonc` continua no repositório para os comandos do Wrangler
 * (migrações do D1 e deploy). Mantenha os dois arquivos em sincronia ao trocar o ID do D1.
 */
export default defineConfig({
  worker: {
    name: "sentinelx",
    compatibilityDate: "2026-12-30",
    entrypoint: "./src/server/index.ts",
    observability: {
      enabled: true,
    },
    assets: {
      notFoundHandling: "single-page-application",
      runWorkerFirst: ["/api/*"],
    },
    triggers: [triggers.scheduled({ schedule: "* * * * *" })],
    env: {
      DB: bindings.d1({
        name: "sentinelx-db",
        id: "0346225f-b47a-4229-bb5c-08ea1414a782",
      }),
    },
  },
});
