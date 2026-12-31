import { Hono } from "hono";

import { MAX_ACTIVE_MONITORS_GLOBAL, MAX_MONITORS_PER_USER } from "@/shared/constants";
import {
  monitorCreateSchema,
  monitorRangeSchema,
  monitorUpdateSchema,
} from "@/shared/schemas/monitors";
import type {
  MonitorDetailResponse,
  MonitorIncidentsResponse,
  MonitorListResponse,
  MonitorMutationResponse,
} from "@/shared/types";

import { ApiError } from "../lib/errors";
import { userWriteRateLimit } from "../middleware/rate-limit";
import { requireAuth, requireCsrf } from "../middleware/security";
import { createMonitorForUser } from "../services/monitors/create";
import { getMonitorDetailForUser } from "../services/monitors/detail";
import { monitorNotFoundError } from "../services/monitors/errors";
import { listIncidentsForUser } from "../services/monitors/incidents";
import {
  deleteMonitorForUser,
  pauseMonitorForUser,
  resumeMonitorForUser,
} from "../services/monitors/lifecycle";
import { listMonitorsForUser } from "../services/monitors/list";
import { updateMonitorForUser } from "../services/monitors/update";
import type { AppEnv } from "../types";
import { parseJsonBody } from "./validation";

export const monitorRoutes = new Hono<AppEnv>();

/** Rotas de escrita: sessão + CSRF + limite de 60/min por usuário. */
const writeMiddleware = [requireAuth, requireCsrf, userWriteRateLimit] as const;

function requireWebhookSecret(env: Env): string {
  const secret = env.WEBHOOK_ENCRYPTION_KEY;
  if (!secret) {
    throw new ApiError(500, "server_misconfigured", "Configuração do servidor incompleta.");
  }
  return secret;
}

monitorRoutes.get("/monitors", requireAuth, async (c) => {
  const user = c.get("user");
  const monitors = await listMonitorsForUser(c.get("db"), user.id);
  const body: MonitorListResponse = {
    monitors,
    limits: {
      perUser: MAX_MONITORS_PER_USER,
      globalActive: MAX_ACTIVE_MONITORS_GLOBAL,
    },
  };
  return c.json(body, 200);
});

monitorRoutes.post("/monitors", ...writeMiddleware, async (c) => {
  const user = c.get("user");
  const input = await parseJsonBody(c, monitorCreateSchema);
  const monitor = await createMonitorForUser({
    db: c.get("db"),
    userId: user.id,
    input,
    webhookSecret: requireWebhookSecret(c.env),
    now: Date.now(),
  });
  const body: MonitorMutationResponse = { monitor };
  return c.json(body, 201);
});

monitorRoutes.get("/monitors/:id", requireAuth, async (c) => {
  const user = c.get("user");
  const rangeResult = monitorRangeSchema.safeParse(c.req.query("range") ?? "24h");
  if (!rangeResult.success) {
    throw new ApiError(422, "validation_error", "Verifique os campos destacados.", {
      range: ["Use um período válido: 24h, 7d ou 30d."],
    });
  }

  const result = await getMonitorDetailForUser(
    c.get("db"),
    user.id,
    c.req.param("id"),
    rangeResult.data,
    Date.now(),
  );
  if (!result) {
    throw monitorNotFoundError();
  }

  const body: MonitorDetailResponse = result;
  return c.json(body, 200);
});

monitorRoutes.patch("/monitors/:id", ...writeMiddleware, async (c) => {
  const user = c.get("user");
  const input = await parseJsonBody(c, monitorUpdateSchema);
  const monitor = await updateMonitorForUser({
    db: c.get("db"),
    userId: user.id,
    monitorId: c.req.param("id"),
    input,
    webhookSecret: requireWebhookSecret(c.env),
    now: Date.now(),
  });
  if (!monitor) {
    throw monitorNotFoundError();
  }

  const body: MonitorMutationResponse = { monitor };
  return c.json(body, 200);
});

monitorRoutes.delete("/monitors/:id", ...writeMiddleware, async (c) => {
  const user = c.get("user");
  const deleted = await deleteMonitorForUser(c.get("db"), user.id, c.req.param("id"));
  if (!deleted) {
    throw monitorNotFoundError();
  }
  return c.body(null, 204);
});

monitorRoutes.post("/monitors/:id/pause", ...writeMiddleware, async (c) => {
  const user = c.get("user");
  const monitor = await pauseMonitorForUser({
    db: c.get("db"),
    userId: user.id,
    monitorId: c.req.param("id"),
    now: Date.now(),
  });
  if (!monitor) {
    throw monitorNotFoundError();
  }

  const body: MonitorMutationResponse = { monitor };
  return c.json(body, 200);
});

monitorRoutes.post("/monitors/:id/resume", ...writeMiddleware, async (c) => {
  const user = c.get("user");
  const monitor = await resumeMonitorForUser({
    db: c.get("db"),
    userId: user.id,
    monitorId: c.req.param("id"),
    now: Date.now(),
  });
  if (!monitor) {
    throw monitorNotFoundError();
  }

  const body: MonitorMutationResponse = { monitor };
  return c.json(body, 200);
});

monitorRoutes.get("/monitors/:id/incidents", requireAuth, async (c) => {
  const user = c.get("user");
  const incidents = await listIncidentsForUser(c.get("db"), user.id, c.req.param("id"));
  if (!incidents) {
    throw monitorNotFoundError();
  }

  const body: MonitorIncidentsResponse = { incidents };
  return c.json(body, 200);
});
