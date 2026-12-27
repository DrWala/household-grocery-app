/** Fixed-window counter of attempts, keyed by caller (for example a hashed IP address). */
const windowStart = (now: number, windowMs: number) => Math.floor(now / windowMs) * windowMs

/**
 * Counts this attempt first and then says whether it is within the limit, so attempts that arrive at the
 * same moment cannot all slip through. Call `refundAttempt` when the attempt turns out to be a success.
 */
export async function takeAttempt(db: D1Database, key: string, limit: number, windowMs: number, now: number): Promise<boolean> {
  const w = windowStart(now, windowMs)
  const [counted] = await db.batch<{ count: number }>([
    db.prepare('INSERT INTO rate_limits (key, window_start, count) VALUES (?, ?, 1) ON CONFLICT (key, window_start) DO UPDATE SET count = count + 1 RETURNING count')
      .bind(key, w),
    db.prepare('DELETE FROM rate_limits WHERE window_start < ?').bind(w - windowMs),
  ])
  return counted.results[0].count <= limit
}

export async function refundAttempt(db: D1Database, key: string, windowMs: number, now: number): Promise<void> {
  await db.prepare('UPDATE rate_limits SET count = MAX(count - 1, 0) WHERE key = ? AND window_start = ?')
    .bind(key, windowStart(now, windowMs)).run()
}
