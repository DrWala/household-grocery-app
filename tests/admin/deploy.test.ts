import { describe, expect, it, vi } from 'vitest'
import { buildDeployConfig, defaultStages, runDeploy, type Stage } from '../../scripts/deploy-lib.ts'

const ok = (name: string): Stage => ({ name, run: vi.fn(async () => true) })
const bad = (name: string): Stage => ({ name, run: vi.fn(async () => false) })
const deps = (stages: Stage[], over: Partial<Parameters<typeof runDeploy>[0]> = {}) => ({
  stages, hasProductionConfig: () => true, confirm: vi.fn(async () => true), wranglerDeploy: vi.fn(async () => {}), log: () => {}, ...over,
})

describe('runDeploy', () => {
  it('runs every stage, then deploys once after confirmation', async () => {
    const d = deps([ok('a'), ok('b')])
    expect(await runDeploy(d)).toBe(0)
    expect(d.confirm).toHaveBeenCalledTimes(1)
    expect(d.wranglerDeploy).toHaveBeenCalledTimes(1)
  })

  it('stops at the first failing stage and never deploys', async () => {
    const [a, b, c] = [ok('a'), bad('b'), ok('c')]
    const d = deps([a, b, c])
    expect(await runDeploy(d)).toBe(1)
    expect(c.run).not.toHaveBeenCalled()
    expect(d.confirm).not.toHaveBeenCalled()
    expect(d.wranglerDeploy).not.toHaveBeenCalled()
  })

  it('refuses to deploy without the ignored production config', async () => {
    const d = deps([ok('a')], { hasProductionConfig: () => false })
    expect(await runDeploy(d)).toBe(1)
    expect(d.wranglerDeploy).not.toHaveBeenCalled()
  })

  it('does not deploy unless the owner confirms', async () => {
    const d = deps([ok('a')], { confirm: vi.fn(async () => false) })
    expect(await runDeploy(d)).toBe(1)
    expect(d.wranglerDeploy).not.toHaveBeenCalled()
  })

  it('treats a stage that throws as a failure', async () => {
    const d = deps([{ name: 'boom', run: async () => { throw new Error('x') } }])
    expect(await runDeploy(d)).toBe(1)
    expect(d.wranglerDeploy).not.toHaveBeenCalled()
  })
})

describe('defaultStages', () => {
  it('checks everything the spec lists, in a fixed order, with no deploy stage', () => {
    expect(defaultStages().map((s) => s.name)).toEqual([
      'lint', 'typecheck', 'unit and API tests', 'browser tests', 'production build', 'migrations on a fresh local database',
    ])
  })
})

describe('buildDeployConfig', () => {
  const built = { name: 'household-grocery', d1_databases: [{ binding: 'DB', database_id: '0000', database_name: 'x' }], vars: { APP_URL: 'http://localhost:5173' } }
  it('puts the real database and address into the built config', () => {
    const out = buildDeployConfig(built, { appUrl: 'https://family.example.workers.dev', cloudflareAccountId: 'acc123', d1DatabaseId: 'db456' })
    expect(out.d1_databases[0].database_id).toBe('db456')
    expect(out.vars.APP_URL).toBe('https://family.example.workers.dev')
    expect(out.account_id).toBe('acc123')
    expect(out.vars).not.toHaveProperty('DEV_INSECURE_COOKIES')
  })
  it('refuses placeholder values', () => {
    expect(() => buildDeployConfig(built, { appUrl: 'https://YOUR-APP.YOUR-SUBDOMAIN.workers.dev', cloudflareAccountId: 'a', d1DatabaseId: 'YOUR_DATABASE_ID' })).toThrow(/placeholder/i)
  })
})
