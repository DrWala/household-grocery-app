import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'

/** Finds built files that contain any forbidden string. Returns paths relative to `dir`. */
export function scanForbidden(dir: string, needles: string[]): Array<{ file: string; needle: string }> {
  const hits: Array<{ file: string; needle: string }> = []
  const walk = (d: string) => {
    for (const name of readdirSync(d)) {
      const full = path.join(d, name)
      if (statSync(full).isDirectory()) walk(full)
      else if (/\.(js|mjs|html|json|map)$/.test(name)) {
        const text = readFileSync(full, 'utf8')
        for (const needle of needles) if (text.includes(needle)) hits.push({ file: path.relative(dir, full), needle })
      }
    }
  }
  walk(dir)
  return hits
}
