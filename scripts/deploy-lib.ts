import { execFileSync } from 'node:child_process'

export type Stage = { name: string; run: () => Promise<boolean> | boolean }
export type ProductionConfig = { appUrl: string; cloudflareAccountId: string; d1DatabaseId: string }

const sh = (cmd: string, args: string[], env: NodeJS.ProcessEnv = process.env) => {
  try { execFileSync(cmd, args, { stdio: 'inherit', env }); return true } catch { return false }
}

/** Everything that must pass locally before anything can be deployed. */
export function defaultStages(): Stage[] {
  return [
    { name: 'lint', run: () => sh('npm', ['run', 'lint']) },
    { name: 'typecheck', run: () => sh('npx', ['tsc', '-b']) },
    { name: 'unit and API tests', run: () => sh('npm', ['test']) },
    { name: 'browser tests', run: () => sh('npm', ['run', 'test:e2e']) },
    { name: 'production build', run: () => sh('npx', ['vite', 'build', '--mode', 'production']) },
    {
      name: 'migrations on a fresh local database',
      run: () => sh('npx', ['tsx', 'scripts/reset-db.ts'], { ...process.env, LOCAL_STATE_DIR: '.wrangler/deploy-check' }),
    },
  ]
}

export type DeployDeps = {
  stages: Stage[]
  hasProductionConfig: () => boolean
  confirm: () => Promise<boolean>
  wranglerDeploy: () => Promise<void>
  log: (line: string) => void
}

/** Returns the process exit code. Deploys only if every stage passed, the production config exists and the owner confirms. */
export async function runDeploy(d: DeployDeps): Promise<number> {
  for (const s of d.stages) {
    d.log(`\n== ${s.name}`)
    let passed = false
    try { passed = await s.run() } catch { passed = false }
    if (!passed) { d.log(`\nStopped: "${s.name}" failed. Nothing was deployed.`); return 1 }
  }
  if (!d.hasProductionConfig()) {
    d.log('\nAll checks passed, but production.config.json is missing (copy production.config.example.json and fill it in). Nothing was deployed.')
    return 1
  }
  if (!(await d.confirm())) { d.log('\nNot confirmed. Nothing was deployed.'); return 1 }
  await d.wranglerDeploy()
  return 0
}

type BuiltConfig = { d1_databases: Array<{ database_id: string; [k: string]: unknown }>; vars: Record<string, string>; [k: string]: unknown }

/** Fills the built Worker config with the real database and address. Refuses the example's placeholder values. */
export function buildDeployConfig<T extends BuiltConfig>(built: T, prod: ProductionConfig): T & { account_id: string } {
  if (Object.values(prod).some((v) => !v || /YOUR[-_]/i.test(v))) throw new Error('production.config.json still has placeholder values')
  const { DEV_INSECURE_COOKIES: _dropped, ...vars } = built.vars
  return {
    ...built,
    account_id: prod.cloudflareAccountId,
    d1_databases: built.d1_databases.map((db) => ({ ...db, database_id: prod.d1DatabaseId })),
    vars: { ...vars, APP_URL: prod.appUrl },
  }
}
