/** The oldest app build allowed to receive data. Older builds can still send what they have waiting. */
export async function getMinimumBuild(db: D1Database): Promise<number> {
  const row = await db.prepare('SELECT minimum_build FROM app_config WHERE id = 1').first<{ minimum_build: number }>()
  return row?.minimum_build ?? 0
}

export async function getCurrentBuild(db: D1Database): Promise<number> {
  const row = await db.prepare('SELECT current_build FROM app_config WHERE id = 1').first<{ current_build: number }>()
  return row?.current_build ?? 0
}

/** Recorded by whatever publishes a version (the admin tool locally, the deploy command in production). */
export async function setCurrentBuild(db: D1Database, build: number): Promise<void> {
  await db.prepare('UPDATE app_config SET current_build = ? WHERE id = 1').bind(build).run()
}

/** Apps older than this stop receiving data and are asked to update. It can never exceed the current version. */
export async function setMinimumBuild(db: D1Database, minimum: number, currentBuild: number): Promise<void> {
  if (!Number.isInteger(minimum) || minimum < 0) throw new Error('The minimum version must be a whole number, zero or more.')
  if (minimum > currentBuild) throw new Error(`The minimum version (${minimum}) is higher than the current version (${currentBuild}). Everyone would be locked out.`)
  await db.prepare('UPDATE app_config SET minimum_build = ? WHERE id = 1').bind(minimum).run()
}
