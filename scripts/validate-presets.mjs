import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const res = spawnSync('pnpm', ['exec', 'vitest', 'run', 'tests/cfopPresets.test.ts'], {
  cwd: repoRoot,
  stdio: 'inherit'
})

if (res.status !== 0) {
  console.error('[validate-presets] FAILED')
  process.exit(res.status ?? 1)
}
console.log('[validate-presets] PASS — all 176 3x3 presets (LBL + CFOP + Roux) verified.')
