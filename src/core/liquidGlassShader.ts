import type { GlassIntensity } from '@/types/domain'

/**
 * Optical SDF displacement map generator for Apple-style Liquid Glass refraction.
 *
 * Mathematical approach adapted under the MIT License from:
 * - rdev/liquid-glass-react (Copyright 2025 Max Rovensky)
 * - shuding/liquid-glass
 */

export interface LiquidGlassPresetConfig {
  id: GlassIntensity
  label: string
  desc: string
  displacementScale: number
  aberrationIntensity: number
  blurPx: number
  saturationPct: number
}

export const LIQUID_GLASS_PRESETS: Record<GlassIntensity, LiquidGlassPresetConfig> = {
  subtle: {
    id: 'subtle',
    label: '柔和磨砂',
    desc: '轻度边缘折射 + 细腻毛玻璃，阅读极度舒适',
    displacementScale: 16,
    aberrationIntensity: 0.9,
    blurPx: 15,
    saturationPct: 185
  },
  apple: {
    id: 'apple',
    label: '苹果标准',
    desc: '经典 Liquid Glass 光学透镜折射、棱镜高光与镜面描边',
    displacementScale: 34,
    aberrationIntensity: 2.1,
    blurPx: 10,
    saturationPct: 210
  },
  vivid: {
    id: 'vivid',
    label: '晶透强折射',
    desc: '高通透厚玻璃弯曲畸变与明显彩虹色散棱边',
    displacementScale: 54,
    aberrationIntensity: 3.4,
    blurPx: 7,
    saturationPct: 235
  }
}

export const LIQUID_GLASS_PRESET_LIST: LiquidGlassPresetConfig[] = [
  LIQUID_GLASS_PRESETS.subtle,
  LIQUID_GLASS_PRESETS.apple,
  LIQUID_GLASS_PRESETS.vivid
]

export function smoothStep(edge0: number, edge1: number, x: number): number {
  if (edge0 === edge1) return x < edge0 ? 0 : 1
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)))
  return t * t * (3 - 2 * t)
}

export function roundedRectSDF(
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number
): number {
  const qx = Math.abs(x) - width + radius
  const qy = Math.abs(y) - height + radius
  return Math.min(Math.max(qx, qy), 0) + Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) - radius
}

export interface DisplacementFieldResult {
  data: Uint8ClampedArray
  width: number
  height: number
  maxScale: number
}

/**
 * Computes an RGBA displacement field where:
 * - Inner content area stays neutral (128, 128) so text/UI remains crystal-sharp
 * - Outer curved bevel refracts background light radially like a convex crystal meniscus
 * - Extreme 2px border tapers smoothly back to neutral to avoid clipping seams
 */
export function computeLiquidGlassDisplacementField(
  width = 160,
  height = 100
): DisplacementFieldResult {
  const w = Math.max(8, Math.round(width))
  const h = Math.max(8, Math.round(height))
  const raw = new Float32Array(w * h * 2)
  let maxScale = 0

  const denomX = Math.max(1, w - 1)
  const denomY = Math.max(1, h - 1)

  for (let y = 0; y < h; y++) {
    const uy = y / denomY
    const iy = uy - 0.5

    for (let x = 0; x < w; x++) {
      const ux = x / denomX
      const ix = ux - 0.5

      const sdf = roundedRectSDF(ix, iy, 0.31, 0.31, 0.17)
      // Flat neutral center (sdf <= -0.04), smooth optical meniscus bevel toward border
      const bevelT = smoothStep(-0.04, 0.19, sdf)

      let dx = 0
      let dy = 0
      if (bevelT > 0) {
        const dist = Math.hypot(ix, iy) || 1
        // Meniscus refraction curve bends light strongly across the curved rim
        const bend = bevelT * (1.18 - 0.32 * bevelT)
        dx = -(ix / dist) * bend
        dy = -(iy / dist) * bend
      }

      const edgeDist = Math.min(x, y, w - 1 - x, h - 1 - y)
      const edgeFactor = Math.min(1, edgeDist / 2)
      dx *= edgeFactor
      dy *= edgeFactor

      const absMax = Math.max(Math.abs(dx), Math.abs(dy))
      if (absMax > maxScale) maxScale = absMax

      const p = (y * w + x) * 2
      raw[p] = dx
      raw[p + 1] = dy
    }
  }

  const normScale = maxScale > 1e-6 ? maxScale : 1
  const data = new Uint8ClampedArray(w * h * 4)

  for (let i = 0; i < w * h; i++) {
    const dxNorm = raw[i * 2] / normScale
    const dyNorm = raw[i * 2 + 1] / normScale

    const r = Math.max(0, Math.min(255, Math.round(128 + dxNorm * 127)))
    const g = Math.max(0, Math.min(255, Math.round(128 + dyNorm * 127)))

    const out = i * 4
    data[out] = r
    data[out + 1] = g
    data[out + 2] = g
    data[out + 3] = 255
  }

  return { data, width: w, height: h, maxScale: normScale }
}

const FALLBACK_SVG_DISPLACEMENT_URI = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><radialGradient id="g" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="rgb(128,128,128)"/><stop offset="72%" stop-color="rgb(128,128,128)"/><stop offset="94%" stop-color="rgb(196,196,196)"/><stop offset="100%" stop-color="rgb(128,128,128)"/></radialGradient></defs><rect width="100" height="100" fill="url(#g)"/></svg>'
)}`

/**
 * Generates an offline PNG data URI displacement map using an offscreen Canvas 2D surface.
 * Falls back cleanly to a static SVG data URI in headless/jsdom environments.
 */
export function generateLiquidGlassDisplacementMapDataUri(width = 160, height = 100): string {
  if (
    typeof document === 'undefined' ||
    (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent))
  ) {
    return FALLBACK_SVG_DISPLACEMENT_URI
  }

  try {
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(8, Math.round(width))
    canvas.height = Math.max(8, Math.round(height))
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      return FALLBACK_SVG_DISPLACEMENT_URI
    }

    const field = computeLiquidGlassDisplacementField(canvas.width, canvas.height)
    const imageData = ctx.createImageData(field.width, field.height)
    imageData.data.set(field.data)
    ctx.putImageData(imageData, 0, 0)
    const uri = canvas.toDataURL('image/png')
    return uri && uri.startsWith('data:image/') ? uri : FALLBACK_SVG_DISPLACEMENT_URI
  } catch {
    return FALLBACK_SVG_DISPLACEMENT_URI
  }
}
