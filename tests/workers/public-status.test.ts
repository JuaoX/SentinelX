import { describe, expect, it } from "vitest";

import { sha256Hex } from "@/server/lib/crypto";
import { bucket24hStart, HALF_HOUR_MS, utcDayKey } from "@/server/services/monitors/availability";
import { PUBLIC_STATUS_RATE_LIMIT, PUBLIC_STATUS_RATE_LIMIT_WINDOW_MS } from "@/shared/constants";
import type { PublicStatusResponse } from "@/shared/types";

import { insertMonitor, insertUser, testDb, workerFetch } from "./helpers";

const SLUG = "abc123def456";
const SECRET_WEBHOOK = "v1.aaaaaaaaaaaaaaaa.bbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";

interface SeedMonitorOptions {
  slug?: string;
  name?: string;
  url?: string;
  status?: "unknown" | "up" | "down";
  paused?: boolean;
  lastCheckedAt?: number | null;
  webhook?: string | null;
}

async function seedMonitor(
  userId: string,
  options: SeedMonitorOptions = {},
): Promise<{ id: string; slug: string; now: number }> {
  const now = Date.now();
  const id = await insertMonitor(testDb, userId, {
    url: options.url ?? "https://www.exemplo.com.br/area-secreta?token=abc123",
    paused: options.paused ?? false,
    now: now - 86_400_000,
  });
  const slug = options.slug ?? SLUG;
  await testDb
    .prepare(
      `UPDATE monitors
       SET name = ?, slug = ?, last_status = ?, last_checked_at = ?,
           last_response_time_ms = 182, last_http_status = 200,
           webhook_url_encrypted = ?
       WHERE id = ?`,
    )
    .bind(
      options.name ?? "Meu site",
      slug,
      options.status ?? "up",
      options.lastCheckedAt === undefined ? now - 60_000 : options.lastCheckedAt,
      options.webhook === undefined ? SECRET_WEBHOOK : options.webhook,
      id,
    )
    .run();
  return { id, slug, now };
}

async function insertIncident(
  monitorId: string,
  overrides: {
    id?: string;
    startedAt: number;
    openedAt?: number;
    resolvedAt?: number | null;
    causeCode?: string | null;
    causeHttpStatus?: number | null;
  },
): Promise<string> {
  const id = overrides.id ?? crypto.randomUUID();
  const openedAt = overrides.openedAt ?? overrides.startedAt + 60_000;
  await testDb
    .prepare(
      `INSERT INTO incidents
         (id, monitor_id, started_at, opened_at, resolved_at, cause_code, cause_http_status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      id,
      monitorId,
      overrides.startedAt,
      openedAt,
      overrides.resolvedAt ?? null,
      overrides.causeCode === undefined ? "http_status" : overrides.causeCode,
      overrides.causeHttpStatus === undefined ? 503 : overrides.causeHttpStatus,
      openedAt,
      openedAt,
    )
    .run();
  return id;
}

async function readBody(response: Response): Promise<PublicStatusResponse> {
  return (await response.json()) as PublicStatusResponse;
}

describe("GET /api/public/status/:slug", () => {
  it("expõe só a projeção pública: nome, hostname, status, disponibilidade, série e incidentes", async () => {
    const user = await insertUser(testDb, { login: "dono-secreto", id: "user-secreto-123" });
    const { id, now } = await seedMonitor(user.id, { status: "down" });

    // Verificações das últimas 24 h: 3 no ar e 1 fora → 75%.
    for (let index = 0; index < 4; index += 1) {
      await testDb
        .prepare(
          `INSERT INTO checks (monitor_id, checked_at, status, http_status, response_time_ms, error_code)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          id,
          bucket24hStart(now) - index * HALF_HOUR_MS,
          index === 3 ? "down" : "up",
          index === 3 ? 503 : 200,
          index === 3 ? null : 200 + index * 50,
          index === 3 ? "http_status" : null,
        )
        .run();
    }

    // Resumos: 7 d = 18/20, 30 d = 90/100.
    const today = utcDayKey(now);
    await testDb
      .prepare(
        `INSERT INTO daily_summaries
           (monitor_id, day, total_checks, up_checks, response_time_sum_ms, response_time_count, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(id, today, 18, 18, 3600, 18, now)
      .run();
    await testDb
      .prepare(
        `INSERT INTO daily_summaries
           (monitor_id, day, total_checks, up_checks, response_time_sum_ms, response_time_count, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(id, utcDayKey(now - 2 * 86_400_000), 2, 2, 600, 2, now)
      .run();
    const oldDay = utcDayKey(now - 10 * 86_400_000);
    await testDb
      .prepare(
        `INSERT INTO daily_summaries
           (monitor_id, day, total_checks, up_checks, response_time_sum_ms, response_time_count, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(id, oldDay, 80, 70, 16_000, 80, now)
      .run();

    const openIncidentId = await insertIncident(id, {
      startedAt: now - 20 * 60_000,
      openedAt: now - 19 * 60_000,
      causeCode: "http_status",
      causeHttpStatus: 503,
    });
    await insertIncident(id, {
      startedAt: now - 3 * 86_400_000,
      resolvedAt: now - 3 * 86_400_000 + 12 * 60_000,
      causeCode: "timeout",
      causeHttpStatus: null,
    });

    const response = await workerFetch(`/api/public/status/${SLUG}?range=24h`);
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("public, max-age=60");
    expect(response.headers.get("Content-Type")).toContain("application/json");

    const body = await readBody(response);
    expect(Object.keys(body).sort()).toEqual(["incidents", "monitor", "series"]);
    expect(Object.keys(body.monitor).sort()).toEqual([
      "availability",
      "hostname",
      "isPaused",
      "lastCheckedAt",
      "name",
      "openIncident",
      "status",
    ]);
    expect(body.monitor).toMatchObject({
      name: "Meu site",
      hostname: "www.exemplo.com.br",
      status: "down",
      isPaused: false,
      lastCheckedAt: now - 60_000,
    });
    expect(body.monitor.availability.day).toBeCloseTo(0.75, 5);
    expect(body.monitor.availability.week).toBeCloseTo(1, 5);
    expect(body.monitor.availability.month).toBeCloseTo(0.9, 5);
    expect(body.monitor.openIncident).toEqual({
      id: openIncidentId,
      startedAt: now - 20 * 60_000,
      openedAt: now - 19 * 60_000,
      resolvedAt: null,
      causeCode: "http_status",
      causeHttpStatus: 503,
    });

    expect(body.series.range).toBe("24h");
    expect(body.series.points).toHaveLength(48);
    expect(body.series.points.filter((point) => point.avgResponseTimeMs !== null)).toHaveLength(3);

    expect(body.incidents).toHaveLength(2);
    expect(body.incidents[0]?.id).toBe(openIncidentId);
    expect(body.incidents[0]?.resolvedAt).toBeNull();
    expect(body.incidents[1]?.resolvedAt).not.toBeNull();

    const raw = JSON.stringify(body);
    for (const secret of [
      "area-secreta",
      "token=abc123",
      "dono-secreto",
      "user-secreto-123",
      "webhook",
      "discord.com",
      id,
      SECRET_WEBHOOK,
    ]) {
      expect(raw).not.toContain(secret);
    }
  });

  it("limita os incidentes públicos aos 20 mais recentes", async () => {
    const user = await insertUser();
    const { id, now } = await seedMonitor(user.id);
    for (let index = 0; index < 23; index += 1) {
      await insertIncident(id, {
        startedAt: now - (index + 1) * 86_400_000,
        resolvedAt: now - (index + 1) * 86_400_000 + 60_000,
      });
    }

    const response = await workerFetch(`/api/public/status/${SLUG}`);
    expect(response.status).toBe(200);
    const body = await readBody(response);
    expect(body.incidents).toHaveLength(20);
    expect(body.incidents[0]?.startedAt).toBe(now - 86_400_000);
    expect(body.incidents[19]?.startedAt).toBe(now - 20 * 86_400_000);
  });

  it("valida ?range e gera séries de 7 e 30 pontos com o padrão 24 h", async () => {
    const user = await insertUser();
    const { id, now } = await seedMonitor(user.id);
    await testDb
      .prepare(
        `INSERT INTO daily_summaries
           (monitor_id, day, total_checks, up_checks, response_time_sum_ms, response_time_count, updated_at)
         VALUES (?, ?, 10, 10, 2500, 10, ?)`,
      )
      .bind(id, utcDayKey(now), now)
      .run();

    const defaultResponse = await workerFetch(`/api/public/status/${SLUG}`);
    expect((await readBody(defaultResponse)).series.range).toBe("24h");

    const week = await readBody(await workerFetch(`/api/public/status/${SLUG}?range=7d`));
    expect(week.series.range).toBe("7d");
    expect(week.series.points).toHaveLength(7);
    expect(week.series.points.at(-1)?.avgResponseTimeMs).toBe(250);

    const month = await readBody(await workerFetch(`/api/public/status/${SLUG}?range=30d`));
    expect(month.series.range).toBe("30d");
    expect(month.series.points).toHaveLength(30);
    expect(month.series.points.at(-1)?.avgResponseTimeMs).toBe(250);

    const invalid = await workerFetch(`/api/public/status/${SLUG}?range=90d`);
    expect(invalid.status).toBe(422);
    expect(invalid.headers.get("Cache-Control")).toBe("no-store");
    expect(await invalid.json()).toEqual({
      error: {
        code: "validation_error",
        message: "Verifique os campos destacados.",
        fieldErrors: { range: ["Use um período válido: 24h, 7d ou 30d."] },
      },
    });
  });

  it("responde 404 sem cache para slug inexistente ou reservado demo-*", async () => {
    const user = await insertUser();
    const { id } = await seedMonitor(user.id, { slug: "slug-real-123" });
    // Mesmo que uma linha com slug demo-* exista no banco, a API a trata como inexistente.
    const demoRowId = await insertMonitor(testDb, user.id, { now: Date.now() });
    await testDb
      .prepare("UPDATE monitors SET slug = 'demo-reservado' WHERE id = ?")
      .bind(demoRowId)
      .run();
    expect(id).not.toBe(demoRowId);

    for (const slug of ["nao-existe-000", "demo-reservado", "demo-qualquer"]) {
      const response = await workerFetch(`/api/public/status/${slug}`);
      expect(response.status).toBe(404);
      expect(response.headers.get("Cache-Control")).toBe("no-store");
      expect(await response.json()).toEqual({
        error: { code: "not_found", message: "Status não encontrado." },
      });
    }
  });

  it("exibe monitor pausado com isPaused e sem inventar disponibilidade", async () => {
    const user = await insertUser();
    await seedMonitor(user.id, {
      paused: true,
      status: "down",
      lastCheckedAt: Date.now() - 22 * 60_000,
    });

    const body = await readBody(await workerFetch(`/api/public/status/${SLUG}`));
    expect(body.monitor.isPaused).toBe(true);
    expect(body.monitor.status).toBe("down");
    expect(body.monitor.availability).toEqual({ day: null, week: null, month: null });
    expect(body.monitor.openIncident).toBeNull();
    expect(body.incidents).toEqual([]);
  });

  it("aplica 120 consultas/min por IP com hash no D1 e Retry-After ao exceder", async () => {
    const user = await insertUser();
    await seedMonitor(user.id);
    const ip = "198.51.100.7";

    const first = await workerFetch(`/api/public/status/${SLUG}`, {
      headers: { "CF-Connecting-IP": ip },
    });
    expect(first.status).toBe(200);

    const key = `public:ip:${await sha256Hex(ip)}`;
    const stored = await testDb
      .prepare("SELECT key, count FROM rate_limits")
      .all<{ key: string; count: number }>();
    expect(stored.results).toEqual([{ key, count: 1 }]);
    expect(key).not.toContain(ip);

    // Esgota o contador da janela atual para este IP.
    const now = Date.now();
    await testDb
      .prepare("UPDATE rate_limits SET count = ?, window_start = ?, expires_at = ? WHERE key = ?")
      .bind(PUBLIC_STATUS_RATE_LIMIT, now, now + PUBLIC_STATUS_RATE_LIMIT_WINDOW_MS - 1_000, key)
      .run();

    const blocked = await workerFetch(`/api/public/status/${SLUG}`, {
      headers: { "CF-Connecting-IP": ip },
    });
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("Cache-Control")).toBe("no-store");
    expect(Number(blocked.headers.get("Retry-After"))).toBeGreaterThanOrEqual(1);
    expect(await blocked.json()).toEqual({
      error: {
        code: "rate_limited",
        message: "Muitas consultas em pouco tempo. Aguarde alguns segundos e tente novamente.",
      },
    });

    // Outro IP continua atendido normalmente.
    const otherIp = await workerFetch(`/api/public/status/${SLUG}`, {
      headers: { "CF-Connecting-IP": "198.51.100.8" },
    });
    expect(otherIp.status).toBe(200);
  });

  it("consulta pelo índice único de slug", async () => {
    const rows = await testDb
      .prepare(
        "EXPLAIN QUERY PLAN SELECT id, name, url, last_status, is_paused, last_checked_at FROM monitors WHERE slug = ? LIMIT 1",
      )
      .bind(SLUG)
      .all<{ detail: string }>();
    const plan = rows.results.map((row) => row.detail).join("\n");
    expect(plan).toContain("SEARCH monitors USING INDEX");
  });
});
