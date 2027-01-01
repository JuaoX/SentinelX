import { Hono } from "hono";

import { ApiError, createErrorBody } from "./lib/errors";
import { securityHeaders, withDatabase } from "./middleware/security";
import { authRoutes } from "./routes/auth";
import { healthRoutes } from "./routes/health";
import { monitorRoutes } from "./routes/monitors";
import { publicRoutes } from "./routes/public";
import type { AppEnv } from "./types";

export function createApp(): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.use("*", securityHeaders, withDatabase);

  app.route("/api", healthRoutes);
  app.route("/api", authRoutes);
  app.route("/api", monitorRoutes);
  app.route("/api", publicRoutes);

  app.notFound((c) => c.json(createErrorBody("not_found", "Recurso não encontrado."), 404));

  app.onError((error, c) => {
    if (error instanceof ApiError) {
      if (error.headers) {
        for (const [name, value] of Object.entries(error.headers)) {
          c.header(name, value);
        }
      }
      return c.json(createErrorBody(error.code, error.message, error.fieldErrors), error.status);
    }

    // Nunca registramos corpo da requisição, cookies, tokens ou stack traces de terceiros.
    console.error("unhandled_api_error", { name: error.name });
    return c.json(createErrorBody("internal_error", "Algo deu errado. Tente novamente."), 500);
  });

  return app;
}
