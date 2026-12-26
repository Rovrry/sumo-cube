import { describe, expect, it, beforeEach, afterEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import ClickSparkOverlay from '@/components/common/ClickSparkOverlay.vue'
import InteractiveGridBackdrop from '@/components/common/InteractiveGridBackdrop.vue'
import SnapReticle from '@/components/common/SnapReticle.vue'
import MoveKeyboard from '@/components/formula/MoveKeyboard.vue'
import { useSettingStore } from '@/stores/settingStore'
import {
  subscribeMicroFx,
  triggerClickSpark,
  triggerFairyDust,
  triggerSonicBoom,
  type MicroFxEvent
} from '@/utils/microFx'

describe('Micro-Interaction Suite (Click Spark, Sonic Boom, Fairy Dust, Snap/Target, Cubes/Compass)', () => {
  beforeEach(() => {
    localStorage.clear()
    document.documentElement.dataset.microFx = 'on'
    setActivePinia(createPinia())
  })

  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('persists microFxEnabled in settingStore and reflects data-micro-fx on documentElement', () => {
    const settings = useSettingStore()
    expect(settings.microFxEnabled).toBe(true)
    settings.applyThemeToDocument()
    expect(document.documentElement.getAttribute('data-micro-fx')).toBe('on')

    settings.setMicroFxEnabled(false)
    expect(settings.microFxEnabled).toBe(false)
    expect(document.documentElement.getAttribute('data-micro-fx')).toBe('off')
    expect(localStorage.getItem('cubebase-micro-fx-enabled')).toBe('false')

    settings.setMicroFxEnabled(true)
    expect(document.documentElement.getAttribute('data-micro-fx')).toBe('on')
  })

  it('dispatches spark, boom, and fairy dust events when enabled and suppresses them when disabled', () => {
    const received: MicroFxEvent[] = []
    const unsub = subscribeMicroFx((ev) => received.push(ev))

    triggerClickSpark(120, 80, { color: 'amber', boom: true })
    triggerSonicBoom(60, 60, { color: 'accent' })
    triggerFairyDust(200, 140, { count: 4 })
    expect(received.map((e) => e.kind)).toEqual(['spark', 'boom', 'dust'])

    document.documentElement.dataset.microFx = 'off'
    triggerClickSpark(10, 10)
    triggerFairyDust(10, 10)
    expect(received.length).toBe(3)

    unsub()
  })

  it('mounts ClickSparkOverlay and fires spark event on delegated [data-fx-spark] clicks', () => {
    const received: MicroFxEvent[] = []
    const unsub = subscribeMicroFx((ev) => received.push(ev))
    const overlay = mount(ClickSparkOverlay, { attachTo: document.body })

    const btn = document.createElement('button')
    btn.dataset.fxSpark = 'boom:emerald'
    document.body.appendChild(btn)
    btn.click()

    expect(received.length).toBe(1)
    expect(received[0]).toMatchObject({ kind: 'spark', color: 'emerald', boom: true })

    overlay.unmount()
    unsub()
  })

  it('mounts SnapReticle, MoveKeyboard target reticle, and InteractiveGridBackdrop (cubes & compass) cleanly', () => {
    const snap = mount(SnapReticle, { props: { mode: 'snap', watchKey: '0' } })
    expect(snap.find('[data-testid="fx-snap-frame"]').exists()).toBe(true)

    const kb = mount(MoveKeyboard, { props: { mode: '3x3' } })
    expect(kb.find('[data-testid="fx-target-reticle"]').exists()).toBe(true)

    const cubes = mount(InteractiveGridBackdrop, { props: { variant: 'cubes', active: true } })
    expect(cubes.find('[data-testid="fx-backdrop-cubes"]').exists()).toBe(true)

    const compass = mount(InteractiveGridBackdrop, { props: { variant: 'compass', active: false } })
    expect(compass.find('[data-testid="fx-backdrop-compass"]').exists()).toBe(true)

    snap.unmount()
    kb.unmount()
    cubes.unmount()
    compass.unmount()
  })
})
