import { resolveCanonicalMove } from '@/config/cubeModes'
import type { CubeMode } from '@/types/domain'

const bundledMoveModules = import.meta.glob('../assets/cube-moves/*/*.svg', {
  eager: true,
  import: 'default'
}) as Record<string, string>

const MOVE_ASSET_MAP = new Map<string, string>()

for (const [assetPath, url] of Object.entries(bundledMoveModules)) {
  const match = assetPath.match(/cube-moves\/(2x2|3x3|4x4)\/(.+)\.svg$/)
  if (!match) continue
  const [, mode, rawMoveName] = match
  const moveName = rawMoveName.replace(/双层$/, '')
  MOVE_ASSET_MAP.set(`${mode}_${moveName}`, url)
}

export function getBundledMoveSvg(mode: CubeMode, token: string): string | null {
  const canonical = resolveCanonicalMove(token, mode)
  return MOVE_ASSET_MAP.get(`${mode}_${canonical}`) ?? MOVE_ASSET_MAP.get(`${mode}_${token}`) ?? null
}

export function getBundledMoveCount(): number {
  return MOVE_ASSET_MAP.size
}
