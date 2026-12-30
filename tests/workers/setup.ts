import { env } from "cloudflare:workers";
import { applyD1Migrations } from "cloudflare:test";
import { beforeEach } from "vitest";

interface TestBindings {
  DB: D1Database;
  TEST_MIGRATIONS: Array<{ name: string; queries: string[] }>;
}

const testEnv = env as unknown as TestBindings;

// As migrações são aplicadas uma vez por arquivo de teste (idempotente via d1_migrations).
await applyD1Migrations(testEnv.DB, testEnv.TEST_MIGRATIONS);

// No plugin atual o armazenamento não é revertido automaticamente entre testes:
// limpamos todas as tabelas antes de cada teste para isolamento previsível.
beforeEach(async () => {
  await testEnv.DB.batch([
    testEnv.DB.prepare("DELETE FROM notifications"),
    testEnv.DB.prepare("DELETE FROM incidents"),
    testEnv.DB.prepare("DELETE FROM daily_summaries"),
    testEnv.DB.prepare("DELETE FROM checks"),
    testEnv.DB.prepare("DELETE FROM monitors"),
    testEnv.DB.prepare("DELETE FROM sessions"),
    testEnv.DB.prepare("DELETE FROM users"),
    testEnv.DB.prepare("DELETE FROM rate_limits"),
  ]);
});
