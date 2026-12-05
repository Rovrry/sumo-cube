import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import SafeSvgViewer from '@/components/legend/SafeSvgViewer.vue'
import FormulaGraphic from '@/components/formula/FormulaGraphic.vue'
import FormulaEditorModal from '@/components/formula/FormulaEditorModal.vue'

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
})
