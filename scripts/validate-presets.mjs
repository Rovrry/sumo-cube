import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const vitestEntry = path.join(repoRoot, 'node_modules', 'vitest', 'vitest.mjs')
const res = spawnSync(
  process.execPath,
  [vitestEntry, 'run', 'tests/cfopPresets.test.ts', 'tests/nxnPresets.test.ts', 'tests/advancedPresets.test.ts'],
  {
    cwd: repoRoot,
    stdio: 'inherit'
  }
)

if (res.error) {
  console.error('[validate-presets] FAILED:', res.error.message)
  process.exit(1)
}
if (res.status !== 0) {
  console.error('[validate-presets] FAILED')
  process.exit(res.status ?? 1)
}
console.log('[validate-presets] PASS — all 369 presets (2x2 + 3x3 incl. Beginner LBL 29 / ZB / COLL / WV / 3BLD 25 + 4x4) verified.')
