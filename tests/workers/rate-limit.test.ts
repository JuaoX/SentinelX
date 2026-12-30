import { describe, expect, it } from "vitest";

import { createDb } from "@/server/db/client";
import { consumeRateLimit } from "@/server/services/rate-limit";

import { testDb } from "./helpers";

describe("rate limit atômico no D1", () => {
  it("permite até o limite, bloqueia com Retry-After e reinicia na janela seguinte", async () => {
    const db = createDb(testDb);
    const now = 1_800_000_000_000;
    const windowMs = 10 * 60 * 1000;
    const key = "test:ip:abc";

    await expect(consumeRateLimit(db, key, 2, windowMs, now)).resolves.toEqual({
      allowed: true,
      limit: 2,
      remaining: 1,
      retryAfterSeconds: 0,
    });

    await expect(consumeRateLimit(db, key, 2, windowMs, now + 1000)).resolves.toEqual({
      allowed: true,
      limit: 2,
      remaining: 0,
      retryAfterSeconds: 0,
    });

    await expect(consumeRateLimit(db, key, 2, windowMs, now + 2000)).resolves.toEqual({
      allowed: false,
      limit: 2,
      remaining: 0,
      retryAfterSeconds: 598,
    });

    const row = await testDb
      .prepare("SELECT window_start, count, expires_at FROM rate_limits WHERE key = ?")
      .bind(key)
      .first<{ window_start: number; count: number; expires_at: number }>();
    expect(row).toEqual({ window_start: now, count: 3, expires_at: now + windowMs });

    // Exatamente no fim da janela, o contador zera.
    await expect(consumeRateLimit(db, key, 2, windowMs, now + windowMs)).resolves.toEqual({
      allowed: true,
      limit: 2,
      remaining: 1,
      retryAfterSeconds: 0,
    });

    const resetRow = await testDb
      .prepare("SELECT window_start, count, expires_at FROM rate_limits WHERE key = ?")
      .bind(key)
      .first<{ window_start: number; count: number; expires_at: number }>();
    expect(resetRow).toEqual({
      window_start: now + windowMs,
      count: 1,
      expires_at: now + windowMs * 2,
    });
  });

  it("mantém contadores independentes por chave", async () => {
    const db = createDb(testDb);
    const now = 1_800_000_000_000;

    await consumeRateLimit(db, "a", 1, 60_000, now);
    const blockedA = await consumeRateLimit(db, "a", 1, 60_000, now);
    const allowedB = await consumeRateLimit(db, "b", 1, 60_000, now);

    expect(blockedA.allowed).toBe(false);
    expect(allowedB.allowed).toBe(true);
    expect(allowedB.remaining).toBe(0);
  });
});
