import { describe, expect, it, vi } from 'vitest'
import { createSolvedCubies } from '@/core/cube3dEngine'
import { drawMaglevCube3D, easeMaglevSnap, inspectMaglevStructure } from '@/core/maglevCubeRenderer'

function createMockCtx() {
  const grad = { addColorStop: vi.fn() }
  const fill = vi.fn()
  const stroke = vi.fn()
  const arc = vi.fn()
  const quadraticCurveTo = vi.fn()
  const ctx = {
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    quadraticCurveTo,
    arc,
    rect: vi.fn(),
    roundRect: vi.fn(),
    fill,
    stroke,
    fillText: vi.fn(),
    measureText: vi.fn(() => ({ width: 120 })),
    createRadialGradient: vi.fn(() => grad),
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    globalAlpha: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic'
  }
  return {
    ctx: ctx as unknown as CanvasRenderingContext2D,
    fill,
    stroke,
    arc,
    quadraticCurveTo
  }
}

describe('Flagship MagLev 3D Cube Modeling Engine', () => {
  it('models 6-axis ball-core, 12 opposing MagLev rings, and 8 corner magnetic struts', () => {
    expect(inspectMaglevStructure(3)).toEqual({
      ballCoreAxes: 6,
      opposingMaglevRings: 12,
      cornerMagneticStruts: 8,
      edgeMagnetPairs: 24
    })
    expect(inspectMaglevStructure(2).opposingMaglevRings).toBe(12)
  })

  it('provides smooth magnetic auto-alignment snap easing from 0 to 1', () => {
    expect(easeMaglevSnap(0)).toBe(0)
    expect(easeMaglevSnap(1)).toBe(1)
    expect(easeMaglevSnap(0.5)).toBeGreaterThan(0.4)
    expect(easeMaglevSnap(0.85)).toBeGreaterThan(0.92)
  })

  it('renders rounded Florian stickerless UV cubies + MagLev internal core in solid and xray modes across 2x2 and 3x3', () => {
    for (const size of [2, 3] as const) {
      const cubies = createSolvedCubies(size)
      for (const viewMode of ['solid', 'xray'] as const) {
        const { ctx, fill, stroke, arc, quadraticCurveTo } = createMockCtx()
        drawMaglevCube3D(ctx, cubies, {
          size,
          width: 420,
          height: 360,
          yaw: -0.58,
          pitch: 0.44,
          zoom: 1.0,
          activeMove: { token: 'R', progress: 0.42 },
          viewMode,
          isDark: true
        })
        expect(fill.mock.calls.length).toBeGreaterThan(20)
        expect(stroke.mock.calls.length).toBeGreaterThan(20)
        // Rounded Florian corners use quadraticCurveTo
        expect(quadraticCurveTo.mock.calls.length).toBeGreaterThan(20)
        // Ball-core hub + corner magnet capsules use arc()
        expect(arc.mock.calls.length).toBeGreaterThanOrEqual(9)
      }
    }
  })
})
