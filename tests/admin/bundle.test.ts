import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { scanForbidden } from '../../scripts/check-bundle.ts'

describe('scanForbidden', () => {
  it('reports files that contain a forbidden string', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'scan-'))
    writeFileSync(path.join(dir, 'a.js'), 'select clock_offset_ms from app_config')
    writeFileSync(path.join(dir, 'b.js'), 'harmless')
    expect(scanForbidden(dir, ['clock_offset_ms'])).toEqual([{ file: 'a.js', needle: 'clock_offset_ms' }])
  })
})

describe('production build', () => {
  it('contains no test-clock code in the Worker or the client', () => {
    execFileSync('npx', ['vite', 'build', '--mode', 'production', '--logLevel', 'error'], { stdio: 'pipe' })
    // Sanity: the Worker really includes the route that uses the clock, so absence below means something.
    const workerDir = 'dist/household_grocery'
    const worker = readdirSync(workerDir).filter((f) => f.endsWith('.js')).map((f) => readFileSync(path.join(workerDir, f), 'utf8')).join('\n')
    expect(worker).toContain('/api/time')
    expect(scanForbidden('dist', ['clock_offset_ms', 'setClockOffset', 'setClientClockOffset'])).toEqual([])
    expect(statSync('dist').isDirectory()).toBe(true)
  }, 120_000)
})
