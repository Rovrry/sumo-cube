import { describe, expect, it } from 'vitest'
import {
  LIQUID_GLASS_PRESETS,
  computeLiquidGlassDisplacementField,
  generateLiquidGlassDisplacementMapDataUri,
  roundedRectSDF
} from '@/core/liquidGlassShader'

describe('liquidGlassShader optical displacement math', () => {
  it('evaluates roundedRectSDF negative inside center and positive outside corners', () => {
    expect(roundedRectSDF(0, 0, 0.36, 0.36, 0.18)).toBeLessThan(0)
    expect(roundedRectSDF(0.49, 0.49, 0.36, 0.36, 0.18)).toBeGreaterThan(0)
  })

  it('produces a symmetric bevel displacement field with neutral center and valid byte channels', () => {
    const w = 64
    const h = 40
    const field = computeLiquidGlassDisplacementField(w, h)

    expect(field.width).toBe(w)
    expect(field.height).toBe(h)
    expect(field.data.length).toBe(w * h * 4)
    expect(field.maxScale).toBeGreaterThan(0)

    const idx = (x: number, y: number) => (y * w + x) * 4

    // Center pixel must remain near neutral (128, 128) so foreground/center stays distortion-free
    const center = idx(Math.floor(w / 2), Math.floor(h / 2))
    expect(Math.abs(field.data[center] - 128)).toBeLessThanOrEqual(4)
    expect(Math.abs(field.data[center + 1] - 128)).toBeLessThanOrEqual(4)
    expect(field.data[center + 3]).toBe(255)

    // Left and right bevel points must displace symmetrically in opposite X directions
    const leftBevel = idx(4, Math.floor(h / 2))
    const rightBevel = idx(w - 5, Math.floor(h / 2))
    const dxLeft = field.data[leftBevel] - 128
    const dxRight = field.data[rightBevel] - 128
    expect(Math.abs(dxLeft)).toBeGreaterThan(8)
    expect(Math.sign(dxLeft)).toBe(-Math.sign(dxRight))

    // Top and bottom bevel points must displace symmetrically in opposite Y directions
    const topBevel = idx(Math.floor(w / 2), 3)
    const bottomBevel = idx(Math.floor(w / 2), h - 4)
    const dyTop = field.data[topBevel + 1] - 128
    const dyBottom = field.data[bottomBevel + 1] - 128
    expect(Math.abs(dyTop)).toBeGreaterThan(8)
    expect(Math.sign(dyTop)).toBe(-Math.sign(dyBottom))

    // Extreme boundary tapers smoothly to neutral to prevent hard clipping seams
    const corner = idx(0, 0)
    expect(field.data[corner]).toBe(128)
    expect(field.data[corner + 1]).toBe(128)
  })

  it('returns a valid offline data:image URI even without native canvas 2d context', () => {
    const uri = generateLiquidGlassDisplacementMapDataUri(64, 40)
    expect(uri.startsWith('data:image/')).toBe(true)
    expect(uri.length).toBeGreaterThan(40)
  })

  it('defines subtle, apple, and vivid optical presets in ascending intensity order', () => {
    expect(LIQUID_GLASS_PRESETS.subtle.displacementScale).toBeLessThan(
      LIQUID_GLASS_PRESETS.apple.displacementScale
    )
    expect(LIQUID_GLASS_PRESETS.apple.displacementScale).toBeLessThan(
      LIQUID_GLASS_PRESETS.vivid.displacementScale
    )
    expect(LIQUID_GLASS_PRESETS.subtle.aberrationIntensity).toBeLessThan(
      LIQUID_GLASS_PRESETS.vivid.aberrationIntensity
    )
  })
})
