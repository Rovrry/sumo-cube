import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import OdometerNumber from '@/components/common/OdometerNumber.vue'
import { createVelocityTracker, rubberBand } from '@/utils/touchPhysics'

describe('touchPhysics & OdometerNumber (P0 + P1)', () => {
  it('rubberBand preserves in-bound values and applies bounded asymptotic resistance outside edges', () => {
    expect(rubberBand(120, 14, 500, 32)).toBe(120)
    const pulledLeft = rubberBand(-100, 14, 500, 32)
    expect(pulledLeft).toBeLessThan(14)
    expect(pulledLeft).toBeGreaterThan(14 - 32)

    const pulledRight = rubberBand(800, 14, 500, 32)
    expect(pulledRight).toBeGreaterThan(500)
    expect(pulledRight).toBeLessThan(500 + 32)
  })

  it('createVelocityTracker computes realistic flick velocity and decays stale holds to zero', () => {
    const tracker = createVelocityTracker(100)
    tracker.push(100, 100, 1000)
    tracker.push(130, 105, 1020)
    tracker.push(180, 115, 1040)
    const fast = tracker.velocity(1045)
    expect(fast.vx).toBeGreaterThan(1000)
    expect(fast.vy).toBeGreaterThan(200)

    // After pausing 120ms without moving, velocity decays to 0
    const paused = tracker.velocity(1170)
    expect(paused).toEqual({ vx: 0, vy: 0 })
  })

  it('OdometerNumber renders accessible string and rolling digit slots for formatted timer stats', () => {
    const wrapper = mount(OdometerNumber, { props: { value: '12.34' } })
    expect(wrapper.attributes('data-odometer-value')).toBe('12.34')
    expect(wrapper.findAll('.cb-odometer-slot')).toHaveLength(4)
    expect(wrapper.findAll('.cb-odometer-static')).toHaveLength(1)
    wrapper.unmount()
  })
})
