import { createApp } from "./app";
import { runScheduled } from "./cron/scheduled";
import { createDb } from "./db/client";

const app = createApp();

export default {
  async fetch(request, env, ctx): Promise<Response> {
    return app.fetch(request, env, ctx);
  },

  async scheduled(controller, env, ctx): Promise<void> {
    ctx.waitUntil(
      runScheduled({
        db: createDb(env.DB),
        webhookSecret: env.WEBHOOK_ENCRYPTION_KEY ?? "",
        scheduledTime: controller.scheduledTime,
      }).catch((error: unknown) => {
        // Apenas o nome do erro vai para o log; nunca URLs, corpos ou segredos.
        console.error("scheduled_run_failed", {
          name: error instanceof Error ? error.name : "unknown",
        });
      }),
    );
  },
} satisfies ExportedHandler<Env>;
