import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const res = spawnSync(
  'pnpm',
  ['exec', 'vitest', 'run', 'tests/cfopPresets.test.ts', 'tests/nxnPresets.test.ts', 'tests/advancedPresets.test.ts'],
  {
    cwd: repoRoot,
    stdio: 'inherit'
  }
)

if (res.status !== 0) {
  console.error('[validate-presets] FAILED')
  process.exit(res.status ?? 1)
}
console.log('[validate-presets] PASS — all 344 presets (2x2 + 3x3 incl. Beginner LBL 29 / ZB / COLL / WV + 4x4) verified.')
