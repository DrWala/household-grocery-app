/** The single source of "now" for server code. In production it is exactly Date.now(). */
export async function serverNow(db: D1Database): Promise<number> {
  if (!__DEV_TOOLS__) return Date.now()
  const row = await db.prepare('SELECT clock_offset_ms AS offset FROM app_config WHERE id = 1').first<{ offset: number }>()
  return Date.now() + (row?.offset ?? 0)
}

/** Development only: shifts the server clock forward to test expiry. Compiled out of production. */
export async function setClockOffset(db: D1Database, ms: number): Promise<void> {
  if (!__DEV_TOOLS__) throw new Error('The test clock does not exist in production builds')
  await db.prepare('UPDATE app_config SET clock_offset_ms = ? WHERE id = 1').bind(ms).run()
}
