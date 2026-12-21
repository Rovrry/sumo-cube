import 'fake-indexeddb/auto'
import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

vi.mock('vue-router', () => ({
  useRouter: () => ({ push: vi.fn() }),
  useRoute: () => ({ path: '/timer' })
}))

describe('GlassLens repeated drag canvas box restoration', () => {
  it('resets engine on.box when idle and restores canvas style dimensions on 2nd and 3rd drags', () => {
    const engineSrc = readFileSync(resolve(process.cwd(), 'src/lib/liquid-glass/engine.ts'), 'utf8')
    const lensSrc = readFileSync(resolve(process.cwd(), 'src/components/common/GlassLens.vue'), 'utf8')

    // Verify exact engine + GlassLens contract
    expect(engineSrc).toContain("if (on.box !== '')")
    expect(engineSrc).toContain("on.box = ''")
    expect(engineSrc).toContain("v.canvas.style.width === '0px' || v.canvas.style.height === '0px'")
    expect(lensSrc).toContain("canvas.style.width = '0px'")
    expect(lensSrc).toContain("canvas.style.visibility = 'hidden'")
    expect(lensSrc).toContain('findTrackedTouch(e.changedTouches)')

    // Simulate exact engine.ts draw() + GlassLens stop() box state machine over 3 consecutive drags
    const st = { left: '0px', top: '0px', width: '0px', height: '0px', visibility: 'hidden' }
    const on = { box: '' }
    const applyDraw = (m: { left: number; top: number; width: number; height: number } | null) => {
      if (!m || m.width < 2 || m.height < 2) {
        if (on.box !== '') {
          on.box = ''
          st.left = '0px'
          st.top = '0px'
          st.width = '0px'
          st.height = '0px'
        }
        return
      }
      const box = `${m.left}|${m.top}|${m.width}|${m.height}`
      if (box !== on.box || st.width === '0px' || st.height === '0px') {
        on.box = box
        st.left = `${m.left}px`
        st.top = `${m.top}px`
        st.width = `${m.width}px`
        st.height = `${m.height}px`
      }
      st.visibility = 'visible'
    }
    const applyGlassLensStop = () => {
      st.visibility = 'hidden'
      st.width = '0px'
      st.height = '0px'
      st.top = '0px'
      st.left = '0px'
    }

    const sameBox = { left: -16, top: -16, width: 172, height: 84 }

    // 1st drag -> settle & stop()
    applyDraw(sameBox)
    expect(st).toEqual({ left: '-16px', top: '-16px', width: '172px', height: '84px', visibility: 'visible' })
    applyGlassLensStop()
    expect(st.width).toBe('0px')
    expect(st.visibility).toBe('hidden')

    // 2nd drag WITHOUT engine seeing a null frame in between (worst-case race!)
    applyDraw(sameBox)
    expect(st).toEqual({ left: '-16px', top: '-16px', width: '172px', height: '84px', visibility: 'visible' })

    // 2nd drag finishes with engine idle null frame + stop()
    applyGlassLensStop()
    applyDraw(null)
    expect(on.box).toBe('')
    expect(st.width).toBe('0px')

    // 3rd drag with exact same geometry
    applyDraw(sameBox)
    expect(st).toEqual({ left: '-16px', top: '-16px', width: '172px', height: '84px', visibility: 'visible' })
  })

  it('switches TimerView tabs and 2x2/3x3/4x4 modes repeatedly without losing active glass highlight', async () => {
    setActivePinia(createPinia())
    const { default: TimerView } = await import('@/views/TimerView.vue')
    const wrapper = mount(TimerView, {
      global: {
        stubs: {
          TimerStatsDashboard: { template: '<div data-testid="stub-stats" />' },
          GlassDateReel: { template: '<div />' }
        }
      }
    })
    await nextTick()

    // Repeatedly switch 2x2 -> 3x3 -> 4x4 -> 2x2
    const modeRadios = () =>
      wrapper.findAll('[aria-label="魔方阶数"] [role="radio"], [aria-label="Cube Mode"] [role="radio"]')
    expect(modeRadios().length).toBe(3)

    for (const idx of [0, 2, 1, 0, 2]) {
      await modeRadios()[idx].trigger('click')
      await nextTick()
      expect(modeRadios()[idx].attributes('aria-checked')).toBe('true')
      expect(modeRadios()[idx].find('[data-glass-highlight]').exists()).toBe(true)
    }

    // Repeatedly switch 计时台 <-> 统计概览
    const statsBtn = wrapper.get('[data-testid="timer-tab-stats"]')
    const timerBtn = wrapper.get('[data-testid="timer-tab-timer"]')
    for (let i = 0; i < 3; i++) {
      await statsBtn.trigger('click')
      await nextTick()
      expect(statsBtn.find('[data-glass-highlight]').exists()).toBe(true)
      await timerBtn.trigger('click')
      await nextTick()
      expect(timerBtn.find('[data-glass-highlight]').exists()).toBe(true)
    }

    wrapper.unmount()
  })
})
