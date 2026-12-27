import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createInterface } from 'node:readline/promises'
import { buildDeployConfig, defaultStages, type ProductionConfig, runDeploy } from './deploy-lib.ts'

// The one deploy command. It checks everything locally first and asks before touching Cloudflare.
const CONFIG = 'production.config.json'
const BUILT = 'dist/household_grocery/wrangler.json'

process.exitCode = await runDeploy({
  stages: defaultStages(),
  log: (l) => console.log(l),
  hasProductionConfig: () => existsSync(CONFIG),
  confirm: async () => {
    const rl = createInterface({ input: process.stdin, output: process.stdout })
    const answer = await rl.question('\nThis changes the LIVE app. Type "deploy" to continue: ')
    rl.close()
    return answer.trim() === 'deploy'
  },
  wranglerDeploy: async () => {
    const prod = JSON.parse(readFileSync(CONFIG, 'utf8')) as ProductionConfig
    const config = buildDeployConfig(JSON.parse(readFileSync(BUILT, 'utf8')), prod)
    const file = path.join(mkdtempSync(path.join(tmpdir(), 'deploy-')), 'wrangler.json')
    writeFileSync(file, JSON.stringify(config, null, 2))
    execFileSync('npx', ['wrangler', 'deploy', '--config', file], { stdio: 'inherit' })
  },
})
