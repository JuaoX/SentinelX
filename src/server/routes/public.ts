import { Hono } from "hono";

import { monitorRangeSchema } from "@/shared/schemas/monitors";
import type { PublicStatusResponse } from "@/shared/types";

import { ApiError } from "../lib/errors";
import { publicStatusRateLimit } from "../middleware/rate-limit";
import { getPublicStatusBySlug } from "../services/monitors/public-status";
import type { AppEnv } from "../types";

export const publicRoutes = new Hono<AppEnv>();

/**
 * Status público de um monitor pelo slug. Sem sessão, com rate limit por IP e
 * cache HTTP de 60 s; a resposta é apenas a projeção pública (nunca URL completa,
 * id interno, dono ou webhook).
 */
publicRoutes.get("/public/status/:slug", publicStatusRateLimit, async (c) => {
  const rangeResult = monitorRangeSchema.safeParse(c.req.query("range") ?? "24h");
  if (!rangeResult.success) {
    throw new ApiError(422, "validation_error", "Verifique os campos destacados.", {
      range: ["Use um período válido: 24h, 7d ou 30d."],
    });
  }

  const result = await getPublicStatusBySlug(
    c.get("db"),
    c.req.param("slug"),
    rangeResult.data,
    Date.now(),
  );
  if (!result) {
    throw new ApiError(404, "not_found", "Status não encontrado.");
  }

  c.header("Cache-Control", "public, max-age=60");
  const body: PublicStatusResponse = result;
  return c.json(body, 200);
});
