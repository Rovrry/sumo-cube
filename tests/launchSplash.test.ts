import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import LaunchSplashOverlay from '@/components/common/LaunchSplashOverlay.vue'
import { createSplashAudioEngine } from '@/utils/splashAudio'

describe('LaunchSplashOverlay', () => {
  afterEach(() => {
    vi.useRealTimers()
    document.body.innerHTML = ''
  })

  it('stays hidden by default under Vitest unless forceShow is enabled', () => {
    setActivePinia(createPinia())
    const wrapper = mount(LaunchSplashOverlay, {
      attachTo: document.body
    })
    expect(document.body.querySelector('[data-testid="launch-splash-overlay"]')).toBeNull()
    wrapper.unmount()
  })

  it('plays all 4 acts in order and dismisses cleanly when forceShow is true', async () => {
    vi.useFakeTimers()
    setActivePinia(createPinia())
    const wrapper = mount(LaunchSplashOverlay, {
      props: { forceShow: true },
      attachTo: document.body
    })

    const overlay = () => document.body.querySelector('[data-testid="launch-splash-overlay"]') as HTMLElement | null

    // Act 1A: 3D die-cut sticker burst with 8 stickers
    expect(overlay()).not.toBeNull()
    expect(overlay()?.dataset.splashStage).toBe('burst')
    expect(document.body.querySelectorAll('[data-testid="splash-sticker"]').length).toBe(8)

    // Act 1B: Snap gather
    vi.advanceTimersByTime(940)
    await wrapper.vm.$nextTick()
    expect(overlay()?.dataset.splashStage).toBe('gather')

    // Act 2: 3D coin flip
    vi.advanceTimersByTime(180)
    await wrapper.vm.$nextTick()
    expect(overlay()?.dataset.splashStage).toBe('flip')

    // Act 3: Golden ink calligraphy write
    vi.advanceTimersByTime(580)
    await wrapper.vm.$nextTick()
    expect(overlay()?.dataset.splashStage).toBe('write')

    // Act 4: Studio lockup + bouncing subtitle
    vi.advanceTimersByTime(950)
    await wrapper.vm.$nextTick()
    expect(overlay()?.dataset.splashStage).toBe('lockup')
    expect(document.body.querySelector('[data-testid="splash-subtitle"]')?.textContent).toBe('素魔·SUMO')

    // Dissolve & unmount
    vi.advanceTimersByTime(1300)
    await wrapper.vm.$nextTick()
    expect(overlay()).toBeNull()
    expect(wrapper.emitted('done')).toBeTruthy()
    wrapper.unmount()
  })

  it('skips immediately when clicked/tapped', async () => {
    vi.useFakeTimers()
    setActivePinia(createPinia())
    const wrapper = mount(LaunchSplashOverlay, {
      props: { forceShow: true },
      attachTo: document.body
    })

    const el = document.body.querySelector('[data-testid="launch-splash-overlay"]') as HTMLElement
    expect(el).not.toBeNull()
    el.click()
    await wrapper.vm.$nextTick()
    expect(el.dataset.splashStage).toBe('exiting')

    vi.advanceTimersByTime(240)
    await wrapper.vm.$nextTick()
    expect(document.body.querySelector('[data-testid="launch-splash-overlay"]')).toBeNull()
    wrapper.unmount()
  })

  it('splashAudio engine handles missing AudioContext cleanly without throwing', () => {
    const engine = createSplashAudioEngine()
    expect(() => engine.start()).not.toThrow()
    expect(() => engine.stop(80)).not.toThrow()
  })
})
