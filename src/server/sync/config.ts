/** The oldest app build allowed to receive data. Older builds can still send what they have waiting. */
export async function getMinimumBuild(db: D1Database): Promise<number> {
  const row = await db.prepare('SELECT minimum_build FROM app_config WHERE id = 1').first<{ minimum_build: number }>()
  return row?.minimum_build ?? 0
}
