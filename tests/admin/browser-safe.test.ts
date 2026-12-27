import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { expect, it } from 'vitest'

const files = (d: string): string[] =>
  readdirSync(d).flatMap((n) => {
    const f = path.join(d, n)
    return statSync(f).isDirectory() ? files(f) : /\.(ts|tsx)$/.test(n) ? [f] : []
  })

// Phones on plain http:// lack these, so client and shared code must not use them.
it('client and shared code avoid APIs missing on plain http', () => {
  const bad = ['src/client', 'src/shared'].flatMap(files).filter((f) => /randomUUID|crypto\.subtle/.test(readFileSync(f, 'utf8')))
  expect(bad).toEqual([])
})
