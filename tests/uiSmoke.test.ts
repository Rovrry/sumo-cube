import { describe, expect, it } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import SafeSvgViewer from '@/components/legend/SafeSvgViewer.vue'
import FormulaGraphic from '@/components/formula/FormulaGraphic.vue'
import FormulaEditorModal from '@/components/formula/FormulaEditorModal.vue'
import Cube3DPlayer from '@/components/cube3d/Cube3DPlayer.vue'
import SearchModal from '@/components/common/SearchModal.vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { useLibraryStore } from '@/stores/libraryStore'
import { useSettingStore } from '@/stores/settingStore'
import { useUiStore } from '@/stores/uiStore'
import { getBlankLegendTemplate } from '@/core/cfopSvgGenerator'

describe('UI component smoke tests', () => {
  it('SafeSvgViewer strips malicious script tags and renders clean image URI', () => {
    const wrapper = mount(SafeSvgViewer, {
      props: {
        image: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><script>alert(1)</script><rect width="10" height="10" fill="#FACC15"/></svg>',
        imageType: 'svg',
        alt: 'Test Legend'
      }
    })
    const img = wrapper.find('img')
    expect(img.exists()).toBe(true)
    const src = img.attributes('src') ?? ''
    expect(src.startsWith('data:image/svg+xml;charset=utf-8,')).toBe(true)
    expect(decodeURIComponent(src).toLowerCase()).not.toContain('<script')
    expect(wrapper.html().toLowerCase()).not.toContain('<script')
  })

  it('FormulaGraphic skips parentheses and renders 4 move items for "(R U R\' U\')"', () => {
    setActivePinia(createPinia())
    const wrapper = mount(FormulaGraphic, {
      props: {
        formula: "(R U R' U')",
        mode: '3x3'
      }
    })
    const items = wrapper.findAll('[data-testid="graphic-move-item"]')
    expect(items.length).toBe(4)
  })

  it('FormulaEditorModal blocks save and shows ambiguity error for 4x4 "U2R"', async () => {
    setActivePinia(createPinia())
    const wrapper = mount(FormulaEditorModal, {
      props: {
        open: true,
        mode: '4x4'
      },
      global: {
        stubs: { teleport: true }
      }
    })
    const input = wrapper.find('input[data-testid="formula-input"]')
    await input.setValue('U2R')
    expect(wrapper.text()).toContain('空格')
    const saveBtn = wrapper.find('button[data-testid="formula-save-btn"]')
    expect(saveBtn.attributes('disabled')).toBeDefined()
  })

  it('4x4 blank legend templates include explicit viewBox attributes for proper scaling', () => {
    expect(getBlankLegendTemplate('4x4', 'top')).toMatch(/viewBox=/i)
    expect(getBlankLegendTemplate('4x4', 'global')).toMatch(/viewBox=/i)
  })

  it('SearchModal navigates back to "/" when selecting a state from "/settings"', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', component: { template: '<div />' } },
        { path: '/settings', component: { template: '<div />' } }
      ]
    })
    await router.push('/settings')
    await router.isReady()

    const library = useLibraryStore()
    library.states = [
      { id: 7, code: 'PLL-T', name: 'PLL T', desc: '', image: '', imageType: '', cubeMode: '3x3', createTime: '' }
    ]
    library.sets = [
      { id: 2, moduleId: 1, name: '全部状态', desc: '', type: 'builtIn', sort: 0, cubeMode: '3x3', createTime: '' }
    ]
    library.relations = [{ id: 1, stateId: 7, setId: 2, sort: 0, cubeMode: '3x3' }]

    const ui = useUiStore()
    ui.searchOpen = true

    const wrapper = mount(SearchModal, {
      global: { plugins: [pinia, router], stubs: { teleport: true } }
    })
    const resultBtn = wrapper.findAll('button').find((b) => b.text().includes('PLL T'))
    expect(resultBtn).toBeTruthy()
    await resultBtn!.trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/')
    expect(library.selectedStateId).toBe(7)
  })

  it('supports pure monochrome black/white theme switching, graphic scaling, and detail pane resize clamping', () => {
    setActivePinia(createPinia())
    const settings = useSettingStore()

    settings.setAccentTheme('mono')
    settings.setThemeMode('dark')
    expect(settings.accentTheme).toBe('mono')
    expect(settings.themeMode).toBe('dark')

    settings.setGraphicScale('xl')
    expect(settings.graphicScale).toBe('xl')

    settings.setDetailPaneWidth(120) // below min -> clamped
    expect(settings.detailPaneWidth).toBeGreaterThanOrEqual(360)
    settings.setDetailPaneWidth(920)
    expect(settings.detailPaneWidth).toBe(920)

    settings.toggleDetailExpanded()
    expect(settings.detailExpanded).toBe(true)
  })

  it('FormulaGraphic renders step indices and toggles active step highlight on click for beginners', async () => {
    setActivePinia(createPinia())
    const wrapper = mount(FormulaGraphic, {
      props: {
        formula: "U R U' R'",
        mode: '3x3',
        scale: 'lg'
      }
    })
    const items = wrapper.findAll('[data-testid="graphic-move-item"]')
    expect(items.length).toBe(4)
    expect(items[0].text()).toContain('1')
    expect(items[3].text()).toContain('4')

    await items[1].trigger('click')
    expect(items[1].attributes('data-active-step')).toBe('true')
  })

  it('Cube3DPlayer renders 3D canvas, supports speed & zoom adjustment, step timeline, and 4x4 fallback', async () => {
    setActivePinia(createPinia())
    const settings = useSettingStore()
    const wrapper = mount(Cube3DPlayer, {
      props: {
        formula: "U R U' R'",
        mode: '3x3'
      }
    })

    expect(wrapper.find('canvas[data-testid="cube3d-canvas"]').exists()).toBe(true)
    expect(wrapper.findAll('[data-testid="cube3d-step-chip"]').length).toBe(4)

    await wrapper.find('button[data-testid="cube3d-speed-0.5"]').trigger('click')
    expect(settings.cube3dSpeed).toBe(0.5)

    const initialZoom = settings.cube3dZoom
    await wrapper.find('button[data-testid="cube3d-zoom-in"]').trigger('click')
    expect(settings.cube3dZoom).toBeGreaterThan(initialZoom)

    await wrapper.find('button[data-testid="cube3d-stage-lg"]').trigger('click')
    expect(settings.cube3dStageSize).toBe('lg')

    const wrapper4x4 = mount(Cube3DPlayer, {
      props: { formula: 'Rw U Rw\'', mode: '4x4' }
    })
    expect(wrapper4x4.text()).toContain('2×2')
    expect(wrapper4x4.text()).toContain('3×3')
  })
})
