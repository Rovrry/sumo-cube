import { describe, expect, it, vi } from 'vitest'
import { isCubiesSolved } from '@/core/cube3dEngine'
import {
  buildIntroSolveStates,
  evaluateSatellitePosition,
  evaluateSciFiCamera,
  evaluateSciFiTimeline,
  SATELLITE_ORBITS,
  SCIFI_INTRO_DURATION_MS,
  SCIFI_SOLVE_MOVES,
  SciFiIntroScene,
  WCA_SCIFI_RGB
} from '@/core/sciFiIntroRenderer'

function createMockCanvasContext() {
  const grad = { addColorStop: vi.fn() }
  const fillCalls = vi.fn()
  const strokeCalls = vi.fn()
  const ctx = {
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    drawImage: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    arc: vi.fn(),
    fill: fillCalls,
    stroke: strokeCalls,
    createRadialGradient: vi.fn(() => grad),
    createLinearGradient: vi.fn(() => grad),
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    globalAlpha: 1,
    globalCompositeOperation: 'source-over'
  }
  return { ctx: ctx as unknown as CanvasRenderingContext2D, fillCalls, strokeCalls }
}

describe('Hardcore Sci-Fi Cosmic Nebula 3D Startup Intro Renderer', () => {
  it('uses strict WCA BOY colors and mathematically solves from scrambled to 100% solved across 4 moves', () => {
    expect(WCA_SCIFI_RGB.U).toEqual([250, 204, 21]) // Yellow
    expect(WCA_SCIFI_RGB.F).toEqual([34, 197, 94]) // Green
    expect(WCA_SCIFI_RGB.R).toEqual([249, 115, 22]) // Orange (right of Green)
    expect(WCA_SCIFI_RGB.L).toEqual([239, 68, 68]) // Red (left of Green)
    expect(WCA_SCIFI_RGB.B).toEqual([59, 130, 246]) // Blue

    const snapshots = buildIntroSolveStates()
    expect(snapshots.length).toBe(SCIFI_SOLVE_MOVES.length + 1)
    expect(isCubiesSolved(snapshots[0])).toBe(false)
    expect(isCubiesSolved(snapshots[snapshots.length - 1])).toBe(true)
  })

  it('sweeps camera in a rotating zoom from distant space into close hero view, and orbits 3 satellite moon cubes that expand on box open', () => {
    const sStart = evaluateSciFiTimeline(0)
    const sMid = evaluateSciFiTimeline(1000)
    const sLock = evaluateSciFiTimeline(2000)
    const sOpen = evaluateSciFiTimeline(2800)
    const sReveal = evaluateSciFiTimeline(3500)
    const sDone = evaluateSciFiTimeline(SCIFI_INTRO_DURATION_MS + 50)

    expect(sStart.phase).toBe('solve')
    expect(sMid.phase).toBe('solve')
    expect(sLock.phase).toBe('lock')
    expect(sOpen.phase).toBe('open')
    expect(sReveal.phase).toBe('reveal')
    expect(sDone.phase).toBe('done')

    // Orbital camera zooms in from far distance (>16) to close framing (<9) while sweeping yaw
    const camStart = evaluateSciFiCamera(sStart)
    const camLock = evaluateSciFiCamera(sLock)
    const camReveal = evaluateSciFiCamera(sReveal)
    expect(camStart.distance).toBeGreaterThan(16)
    expect(camLock.distance).toBeLessThan(9)
    expect(camReveal.distance).toBeLessThan(camLock.distance)
    expect(Math.abs(camLock.yaw - camStart.yaw)).toBeGreaterThan(1.5)

    // 3 inclined satellite mini-cubes orbit around central cube and expand outward on box opening
    expect(SATELLITE_ORBITS.length).toBe(3)
    for (const sat of SATELLITE_ORBITS) {
      const p0 = evaluateSatellitePosition(sat, sStart)
      const p1 = evaluateSatellitePosition(sat, sLock)
      const pOpen = evaluateSatellitePosition(sat, sOpen)
      const r0 = Math.hypot(p0.x, p0.y, p0.z)
      const rOpen = Math.hypot(pOpen.x, pOpen.y, pOpen.z)
      expect(r0).toBeCloseTo(sat.orbitRadius, 1)
      expect(rOpen).toBeGreaterThan(r0 * 1.2)
      // Position moves along 3D orbit over time
      expect(Math.hypot(p1.x - p0.x, p1.y - p0.y, p1.z - p0.z)).toBeGreaterThan(1)
    }
  })

  it('renders cosmic nebula, 3 orbiting WCA moon cubes, glazed hero WCA cube, and 6-petal box opening cleanly across all phases', () => {
    const scene = new SciFiIntroScene()
    for (const t of [150, 1200, 2000, 2750, 3450]) {
      const { ctx, fillCalls, strokeCalls } = createMockCanvasContext()
      const state = scene.render(ctx, 1280, 800, t)
      expect(state.elapsedMs).toBe(t)
      expect(fillCalls.mock.calls.length).toBeGreaterThan(40)
      expect(strokeCalls.mock.calls.length).toBeGreaterThan(40)
    }
  })
})
