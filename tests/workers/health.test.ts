import { describe, expect, it } from "vitest";

import { workerFetch } from "./helpers";

describe("rotas básicas da API", () => {
  it("GET /api/health responde 200 sem depender do D1", async () => {
    const response = await workerFetch("/api/health");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("x-frame-options")).toBe("DENY");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    await expect(response.json()).resolves.toEqual({ status: "ok", service: "sentinelx" });
  });

  it("rota inexistente sob /api responde 404 em JSON", async () => {
    const response = await workerFetch("/api/nao-existe");
    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({
      error: { code: "not_found", message: "Recurso não encontrado." },
    });
  });

  it("não aceita métodos não suportados silenciosamente", async () => {
    const response = await workerFetch("/api/health", { method: "POST" });
    expect(response.status).toBe(404);
  });
});
