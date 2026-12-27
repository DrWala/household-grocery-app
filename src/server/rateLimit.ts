/** Fixed-window counter of failed attempts, keyed by caller (for example a hashed IP address). */
const windowStart = (now: number, windowMs: number) => Math.floor(now / windowMs) * windowMs

/** True while the caller is still under the limit for the current window. */
export async function checkRate(db: D1Database, key: string, limit: number, windowMs: number, now: number): Promise<boolean> {
  const row = await db.prepare('SELECT count FROM rate_limits WHERE key = ? AND window_start = ?')
    .bind(key, windowStart(now, windowMs)).first<{ count: number }>()
  return (row?.count ?? 0) < limit
}

export async function recordFailure(db: D1Database, key: string, windowMs: number, now: number): Promise<void> {
  const w = windowStart(now, windowMs)
  await db.batch([
    db.prepare('INSERT INTO rate_limits (key, window_start, count) VALUES (?, ?, 1) ON CONFLICT (key, window_start) DO UPDATE SET count = count + 1')
      .bind(key, w),
    db.prepare('DELETE FROM rate_limits WHERE window_start < ?').bind(w - windowMs),
  ])
}
