import { Hono } from "hono";

import type { HealthResponse } from "@/shared/types";

import type { AppEnv } from "../types";

export const healthRoutes = new Hono<AppEnv>();

healthRoutes.get("/health", (c) => {
  const body: HealthResponse = { status: "ok", service: "sentinelx" };
  return c.json(body, 200);
});
