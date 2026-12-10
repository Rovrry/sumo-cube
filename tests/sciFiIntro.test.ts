import { describe, expect, it, vi } from 'vitest'
import { isCubiesSolved } from '@/core/cube3dEngine'
import {
  buildIntroSolveStates,
  evaluateSciFiTimeline,
  SCIFI_INTRO_DURATION_MS,
  SCIFI_SOLVE_MOVES,
  SciFiIntroScene
} from '@/core/sciFiIntroRenderer'

function createMockCanvasContext() {
  const grad = { addColorStop: vi.fn() }
  const fillCalls = vi.fn()
  const strokeCalls = vi.fn()
  const ctx = {
    clearRect: vi.fn(),
    fillRect: vi.fn(),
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

describe('Hardcore Sci-Fi 3D Startup Intro Renderer', () => {
  it('starts from a scrambled 3x3 state and mathematically solves cleanly to 100% solved across 4 moves', () => {
    const snapshots = buildIntroSolveStates()
    expect(snapshots.length).toBe(SCIFI_SOLVE_MOVES.length + 1)
    expect(isCubiesSolved(snapshots[0])).toBe(false)
    expect(isCubiesSolved(snapshots[snapshots.length - 1])).toBe(true)
  })

  it('transitions continuously across solve -> lock -> open -> reveal -> done phases with valid normalized progress', () => {
    const s0 = evaluateSciFiTimeline(0)
    expect(s0.phase).toBe('solve')
    expect(s0.moveIndex).toBe(0)
    expect(s0.openProgress).toBe(0)

    const sSolveMid = evaluateSciFiTimeline(900)
    expect(sSolveMid.phase).toBe('solve')
    expect(sSolveMid.moveIndex).toBe(2)

    const sLock = evaluateSciFiTimeline(1600)
    expect(sLock.phase).toBe('lock')
    expect(sLock.chargeProgress).toBeGreaterThan(0)
    expect(sLock.chargeProgress).toBeLessThanOrEqual(1)
    expect(sLock.openProgress).toBe(0)

    const sOpen = evaluateSciFiTimeline(2250)
    expect(sOpen.phase).toBe('open')
    expect(sOpen.openProgress).toBeGreaterThan(0.2)
    expect(sOpen.openProgress).toBeLessThan(1)
    expect(sOpen.revealProgress).toBe(0)

    const sReveal = evaluateSciFiTimeline(2950)
    expect(sReveal.phase).toBe('reveal')
    expect(sReveal.openProgress).toBe(1)
    expect(sReveal.revealProgress).toBeGreaterThan(0)
    expect(sReveal.revealProgress).toBeLessThan(1)

    const sDone = evaluateSciFiTimeline(SCIFI_INTRO_DURATION_MS + 50)
    expect(sDone.phase).toBe('done')
    expect(sDone.overallProgress).toBe(1)
  })

  it('renders every 3D depth phase (solving titanium cube, quantum lock, 6-petal box opening with thick armor walls, reveal) without error', () => {
    const scene = new SciFiIntroScene()
    for (const t of [120, 1620, 2250, 2920]) {
      const { ctx, fillCalls, strokeCalls } = createMockCanvasContext()
      const state = scene.render(ctx, 1280, 800, t)
      expect(state.elapsedMs).toBe(t)
      expect(fillCalls.mock.calls.length).toBeGreaterThan(20)
      expect(strokeCalls.mock.calls.length).toBeGreaterThan(20)
    }
  })
})
