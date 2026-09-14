import { getDb } from './db';

type LimitRow = {
  attempts: number;
  window_started_at: number;
};

export type RateLimitResult = {
  allowed: boolean;
  retryAfterSeconds: number;
};

async function digest(value: string): Promise<string> {
  const bytes = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(value),
  );
  return Array.from(new Uint8Array(bytes), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
}

/** A durable fixed-window limiter. The database upsert makes concurrent
 * requests consume distinct attempts instead of all passing a stale read. */
export async function consumeRateLimit(
  namespace: string,
  subject: string,
  limit: number,
  windowMs: number,
): Promise<RateLimitResult> {
  const now = Date.now();
  const cutoff = now - windowMs;
  const key = `${namespace}:${await digest(subject)}`;
  await getDb()
    .prepare('DELETE FROM security_rate_limits WHERE updated_at < ?')
    .bind(now - 24 * 60 * 60 * 1000)
    .run();
  const row = await getDb()
    .prepare(
      `INSERT INTO security_rate_limits
        (bucket_key, window_started_at, attempts, updated_at)
       VALUES (?, ?, 1, ?)
       ON CONFLICT(bucket_key) DO UPDATE SET
         attempts = CASE
           WHEN security_rate_limits.window_started_at <= ? THEN 1
           ELSE security_rate_limits.attempts + 1
         END,
         window_started_at = CASE
           WHEN security_rate_limits.window_started_at <= ?
             THEN excluded.window_started_at
           ELSE security_rate_limits.window_started_at
         END,
         updated_at = excluded.updated_at
       RETURNING attempts, window_started_at`,
    )
    .bind(key, now, now, cutoff, cutoff)
    .first<LimitRow>();

  const attempts = Number(row?.attempts ?? limit + 1);
  const windowStartedAt = Number(row?.window_started_at ?? now);
  return {
    allowed: attempts <= limit,
    retryAfterSeconds: Math.max(
      1,
      Math.ceil((windowStartedAt + windowMs - now) / 1000),
    ),
  };
}

export async function clearRateLimit(
  namespace: string,
  subject: string,
): Promise<void> {
  const key = `${namespace}:${await digest(subject)}`;
  await getDb()
    .prepare('DELETE FROM security_rate_limits WHERE bucket_key = ?')
    .bind(key)
    .run();
}
