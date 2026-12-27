import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { ADMIN_TOOL_MARKER } from '../../admin/marker'
import { scanForbidden } from '../../scripts/check-bundle.ts'

describe('scanForbidden', () => {
  it('reports files that contain a forbidden string', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'scan-'))
    writeFileSync(path.join(dir, 'a.js'), 'select clock_offset_ms from app_config')
    writeFileSync(path.join(dir, 'b.js'), 'harmless')
    expect(scanForbidden(dir, ['clock_offset_ms'])).toEqual([{ file: 'a.js', needle: 'clock_offset_ms' }])
  })
})

const WORKER_DIR = 'dist/household_grocery'
const readJs = (dir: string) =>
  readdirSync(dir).filter((f) => f.endsWith('.js')).map((f) => readFileSync(path.join(dir, f), 'utf8')).join('\n')

describe('production build', () => {
  beforeAll(() => {
    execFileSync('npx', ['vite', 'build', '--mode', 'production', '--logLevel', 'error'], { stdio: 'pipe' })
  }, 120_000)

  it('really contains the Worker routes, so the absence checks below mean something', () => {
    const worker = readJs(WORKER_DIR)
    expect(worker).toContain('/api/time')
    expect(worker).toContain('/api/join')
  })

  it('contains no test-clock code in the Worker or the client', () => {
    expect(scanForbidden('dist', ['clock_offset_ms', 'setClockOffset', 'setClientClockOffset'])).toEqual([])
  })

  it('contains no admin tool code in the Worker or the client', () => {
    const needles = [ADMIN_TOOL_MARKER, 'createAdminApp', 'getPlatformProxy', 'LOCAL DATA', 'INSERT INTO households', 'INSERT OR IGNORE INTO households']
    expect(scanForbidden('dist', needles)).toEqual([])
  })

  it('stays clean after Wrangler packages the Worker for deployment (dry run, no login)', () => {
    const out = mkdtempSync(path.join(tmpdir(), 'deploy-'))
    execFileSync('npx', ['wrangler', 'deploy', '--dry-run', '--config', `${WORKER_DIR}/wrangler.json`, '--outdir', out], { stdio: 'pipe' })
    expect(readJs(out)).toContain('/api/join')
    expect(scanForbidden(out, [ADMIN_TOOL_MARKER, 'createAdminApp', 'getPlatformProxy', 'clock_offset_ms'])).toEqual([])
  }, 120_000)
})

describe('source boundaries', () => {
  const walk = (d: string): string[] =>
    readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : /\.tsx?$/.test(e.name) ? [path.join(d, e.name)] : []))

  it('nothing the Worker or the app builds from imports the admin tool', () => {
    const offenders = ['src/worker', 'src/server', 'src/shared', 'src/client']
      .flatMap(walk)
      .filter((f) => /from\s+['"][./]*\/?admin\//.test(readFileSync(f, 'utf8')) || /from\s+['"](\.\.\/)+admin/.test(readFileSync(f, 'utf8')))
    expect(offenders).toEqual([])
  })

  it('the Worker entry does not import owner-side account code or seed data', () => {
    const files = walk('src/worker').map((f) => readFileSync(f, 'utf8')).join('\n')
    expect(files).not.toMatch(/server\/accounts|server\/seed/)
  })
})
