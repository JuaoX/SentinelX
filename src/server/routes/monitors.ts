import { Hono } from "hono";

import { MAX_ACTIVE_MONITORS_GLOBAL, MAX_MONITORS_PER_USER } from "@/shared/constants";
import type { MonitorListResponse } from "@/shared/types";

import { requireAuth } from "../middleware/security";
import { listMonitorsForUser } from "../services/monitors/list";
import type { AppEnv } from "../types";

export const monitorRoutes = new Hono<AppEnv>();

/**
 * Rota protegida básica da Fase 2. As operações de criação/edição/pausa chegam na Fase 3;
 * aqui já garantimos sessão obrigatória e consulta filtrada pelo dono.
 */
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
