import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { describe, expect, it } from 'vitest'
import GlassSegmented, { type GlassSegmentedOption } from '@/components/common/GlassSegmented.vue'
import StateWorkspace from '@/components/layout/StateWorkspace.vue'
import { useLibraryStore } from '@/stores/libraryStore'
import { useSettingStore } from '@/stores/settingStore'

const SAMPLE_OPTIONS: GlassSegmentedOption[] = [
  { value: '2x2', label: '二阶', testId: 'mode-2x2' },
  { value: '3x3', label: '三阶', testId: 'mode-3x3' },
  { value: '4x4', label: '四阶', testId: 'mode-4x4' }
]

describe('GlassSegmented & GlassLens', () => {
  it('renders accessible radiogroup with active highlight and glass host contract', () => {
    const wrapper = mount(GlassSegmented, {
      props: {
        modelValue: '3x3',
        options: SAMPLE_OPTIONS,
        groupLabel: '魔方阶数切换',
        glassEnabled: true
      }
    })

    const group = wrapper.find('[role="radiogroup"]')
    expect(group.exists()).toBe(true)
    expect(group.attributes('data-glass-host')).toBe('')
    expect(wrapper.find('canvas[data-glass-lens-canvas]').exists()).toBe(true)

    const radios = wrapper.findAll('[role="radio"]')
    expect(radios).toHaveLength(3)
    expect(radios[0].attributes('aria-checked')).toBe('false')
    expect(radios[1].attributes('aria-checked')).toBe('true')
    expect(radios[2].attributes('aria-checked')).toBe('false')

    expect(radios[1].find('[data-glass-highlight]').exists()).toBe(true)
    expect(radios[0].find('[data-glass-highlight]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('emits select and update:modelValue on click and keyboard arrow navigation', async () => {
    const wrapper = mount(GlassSegmented, {
      props: {
        modelValue: '3x3',
        options: SAMPLE_OPTIONS,
        groupLabel: '魔方阶数切换'
      }
    })

    await wrapper.find('[data-testid="mode-4x4"]').trigger('click')
    expect(wrapper.emitted('select')?.[0]).toEqual(['4x4'])
    expect(wrapper.emitted('update:modelValue')?.[0]).toEqual(['4x4'])

    await wrapper.find('[data-testid="mode-3x3"]').trigger('keydown', { key: 'ArrowLeft' })
    expect(wrapper.emitted('select')?.[1]).toEqual(['2x2'])

    await wrapper.find('[data-testid="mode-3x3"]').trigger('keydown', { key: 'End' })
    expect(wrapper.emitted('select')?.[2]).toEqual(['4x4'])

    await wrapper.find('[data-testid="mode-3x3"]').trigger('keydown', { key: 'Home' })
    expect(wrapper.emitted('select')?.[3]).toEqual(['2x2'])

    wrapper.unmount()
  })

  it('works cleanly with glassEnabled=false (classic mode) and null selection without WebGL2', async () => {
    const wrapper = mount(GlassSegmented, {
      props: {
        modelValue: null,
        options: SAMPLE_OPTIONS,
        groupLabel: '主工作区切换',
        glassEnabled: false
      }
    })

    expect(wrapper.findAll('[data-glass-highlight]')).toHaveLength(0)
    await wrapper.find('[data-testid="mode-2x2"]').trigger('pointerenter')
    await wrapper.find('[data-testid="mode-2x2"]').trigger('pointerdown')
    await wrapper.find('[data-testid="mode-2x2"]').trigger('click')
    expect(wrapper.emitted('select')?.[0]).toEqual(['2x2'])
    wrapper.unmount()
  })

  it('disables native card drag-reorder and automatically sinks mastered formula cases to the bottom', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const library = useLibraryStore()

    library.modules = [
      { id: 1, name: 'OLL', desc: '', type: 'builtIn', sort: 1, cubeMode: '3x3', color: '#4F46E5', createTime: '2026-01-01' }
    ]
    library.sets = [
      { id: 10, moduleId: 1, name: '全部状态', desc: '', type: 'builtIn', sort: 0, cubeMode: '3x3', createTime: '2026-01-01' }
    ]
    library.states = [
      { id: 101, name: 'OLL 01 跑道点', code: 'OLL-01', desc: '', image: '', imageType: '', cubeMode: '3x3', createTime: '2026-01-01' },
      { id: 102, name: 'OLL 02 僵尸点', code: 'OLL-02', desc: '', image: '', imageType: '', cubeMode: '3x3', createTime: '2026-01-01' },
      { id: 103, name: 'OLL 03 反逗号点', code: 'OLL-03', desc: '', image: '', imageType: '', cubeMode: '3x3', createTime: '2026-01-01' }
    ]
    library.relations = [
      { id: 1, setId: 10, stateId: 101, sort: 0, cubeMode: '3x3' },
      { id: 2, setId: 10, stateId: 102, sort: 1, cubeMode: '3x3' },
      { id: 3, setId: 10, stateId: 103, sort: 2, cubeMode: '3x3' }
    ]
    library.formulas = [
      { id: 1001, stateId: 101, content: "R U R'", formatted: "R U R'", hand: '', remark: '', mastered: false, isScramble: false, sort: 0, cubeMode: '3x3', createTime: '2026-01-01' },
      { id: 1002, stateId: 102, content: "F R U R' U' F'", formatted: "F R U R' U' F'", hand: '', remark: '', mastered: false, isScramble: false, sort: 0, cubeMode: '3x3', createTime: '2026-01-01' },
      { id: 1003, stateId: 103, content: "f R U R' U' f'", formatted: "f R U R' U' f'", hand: '', remark: '', mastered: false, isScramble: false, sort: 0, cubeMode: '3x3', createTime: '2026-01-01' }
    ]
    library.selectedModuleId = 1
    library.selectedSetId = 10
    library.selectedStateId = 101

    const ws = mount(StateWorkspace, { global: { plugins: [pinia] } })
    const initialCards = ws.findAll('[data-testid="state-card"]')
    expect(initialCards.map((c) => c.text())).toEqual([
      expect.stringContaining('OLL-01'),
      expect.stringContaining('OLL-02'),
      expect.stringContaining('OLL-03')
    ])
    // Cards must NOT be HTML5 draggable anymore (preserves 2D Liquid Glass drag-select)
    for (const card of initialCards) {
      expect(card.attributes('draggable')).toBeUndefined()
    }

    // Mark OLL-01 as mastered -> automatically sinks to the bottom after OLL-02 & OLL-03
    library.formulas[0].mastered = true
    await ws.vm.$nextTick()

    const reorderedCards = ws.findAll('[data-testid="state-card"]')
    expect(reorderedCards.map((c) => c.text())).toEqual([
      expect.stringContaining('OLL-02'),
      expect.stringContaining('OLL-03'),
      expect.stringContaining('OLL-01')
    ])
    expect(reorderedCards[2].attributes('data-mastered')).toBe('true')
    ws.unmount()
  })

  it('persists glassEdgeEffect presets (clean, accent, wca) and syncs data-glass-edge on root', () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const settings = useSettingStore()
    settings.applyThemeToDocument()
    expect(document.documentElement.getAttribute('data-glass-edge')).toBe('wca')

    for (const fx of ['clean', 'accent', 'wca'] as const) {
      settings.setGlassEdgeEffect(fx)
      expect(settings.glassEdgeEffect).toBe(fx)
      expect(document.documentElement.getAttribute('data-glass-edge')).toBe(fx)
    }
  })
})
