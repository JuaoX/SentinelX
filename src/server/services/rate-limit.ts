import type { Database } from "../db/client";

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterSeconds: number;
}

interface RateLimitRow {
  count: number;
  window_start: number;
}

const CONSUME_RATE_LIMIT_SQL = `
  INSERT INTO rate_limits (key, window_start, count, expires_at)
  VALUES (?, ?, 1, ?)
  ON CONFLICT(key) DO UPDATE SET
    count = CASE WHEN rate_limits.expires_at <= ? THEN 1 ELSE rate_limits.count + 1 END,
    window_start = CASE WHEN rate_limits.expires_at <= ? THEN ? ELSE rate_limits.window_start END,
    expires_at = CASE WHEN rate_limits.expires_at <= ? THEN ? ELSE rate_limits.expires_at END
  RETURNING count, window_start
`;

/**
 * Contador atômico de janela fixa por chave. A janela começa na primeira requisição
 * e é reiniciada quando `expires_at <= agora`; tudo acontece em um único UPSERT.
 */
export async function consumeRateLimit(
  db: Database,
  key: string,
  limit: number,
  windowMs: number,
  now: number,
): Promise<RateLimitResult> {
  const windowEnd = now + windowMs;
  const row = await db.$client
    .prepare(CONSUME_RATE_LIMIT_SQL)
    .bind(key, now, windowEnd, now, now, now, now, windowEnd)
    .first<RateLimitRow>();

  if (!row) {
    throw new Error("Rate limit upsert returned no row");
  }

  const allowed = row.count <= limit;
  const retryAfterSeconds = allowed
    ? 0
    : Math.max(1, Math.ceil((row.window_start + windowMs - now) / 1000));

  return {
    allowed,
    limit,
    remaining: Math.max(0, limit - row.count),
    retryAfterSeconds,
  };
}
