import 'fake-indexeddb/auto'
import { describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import App from '@/App.vue'
import SafeSvgViewer from '@/components/legend/SafeSvgViewer.vue'
import BottomColorBar from '@/components/common/BottomColorBar.vue'
import FormulaCard from '@/components/formula/FormulaCard.vue'
import FormulaGraphic from '@/components/formula/FormulaGraphic.vue'
import FormulaEditorModal from '@/components/formula/FormulaEditorModal.vue'
import Cube3DPlayer from '@/components/cube3d/Cube3DPlayer.vue'
import DesktopSidebar from '@/components/layout/DesktopSidebar.vue'
import MobileLibraryHeader from '@/components/layout/MobileLibraryHeader.vue'
import StateWorkspace from '@/components/layout/StateWorkspace.vue'
import AiMascotFloating from '@/components/ai/AiMascotFloating.vue'
import AboutModal from '@/components/common/AboutModal.vue'
import RecordCelebrationOverlay from '@/components/common/RecordCelebrationOverlay.vue'
import SmartCubeView from '@/views/SmartCubeView.vue'
import AboutView from '@/views/AboutView.vue'
import SettingsView from '@/views/SettingsView.vue'
import TimerView from '@/views/TimerView.vue'
import WorkspaceView from '@/views/WorkspaceView.vue'
import SearchModal from '@/components/common/SearchModal.vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { useLibraryStore } from '@/stores/libraryStore'
import { useSettingStore } from '@/stores/settingStore'
import { useSmartCubeStore } from '@/stores/smartCubeStore'
import { useAiMascotStore } from '@/stores/aiMascotStore'
import { useCelebrationStore } from '@/stores/celebrationStore'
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

    expect(wrapper.find('[data-testid="liquid-glass-slider"]').exists()).toBe(true)
    const speed1Btn = wrapper.find('button[data-testid="cube3d-speed-1"]')
    const speedThumb = wrapper.find('[data-testid="liquid-glass-slider-thumb"]')
    expect(speedThumb.attributes('style')).toContain(speed1Btn.attributes('style')?.match(/left:\s*[^;]+/)?.[0] ?? 'left:')
    await wrapper.find('button[data-testid="cube3d-speed-0.5"]').trigger('click')
    expect(settings.cube3dSpeed).toBe(0.5)

    // Verify dragging the liquid glass slider activates the crystal glass morph state and updates speed
    const sliderTrack = wrapper.find('[data-testid="liquid-glass-slider-track"]')
    vi.spyOn(sliderTrack.element, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      right: 240,
      bottom: 40,
      width: 240,
      height: 40,
      x: 0,
      y: 0,
      toJSON: () => ({})
    })
    await sliderTrack.trigger('pointerdown', { button: 0, clientX: 180, pointerId: 1 })
    expect(sliderTrack.attributes('data-dragging')).toBe('true')
    expect(settings.cube3dSpeed).toBeGreaterThan(1.5)
    window.dispatchEvent(new MouseEvent('pointerup', { button: 0, clientX: 180 }))
    await flushPromises()
    expect(sliderTrack.attributes('data-dragging')).toBe('false')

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

  it('DesktopSidebar groups F2L/OLL/PLL inside CFOP folder and keeps only single icon theme toggle', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', component: { template: '<div />' } },
        { path: '/timer', component: { template: '<div />' } },
        { path: '/smart-cube', component: { template: '<div />' } },
        { path: '/settings', component: { template: '<div />' } },
        { path: '/about', component: { template: '<div />' } }
      ]
    })
    await router.push('/')
    await router.isReady()

    const library = useLibraryStore()
    library.modules = [
      { id: 1, name: '层先法', desc: '', type: 'builtIn', sort: 0, cubeMode: '3x3', color: '#0D9488', createTime: '' },
      { id: 2, name: 'F2L', desc: '', type: 'builtIn', sort: 1, cubeMode: '3x3', color: '#2563EB', folder: 'CFOP', createTime: '' },
      { id: 3, name: 'OLL', desc: '', type: 'builtIn', sort: 2, cubeMode: '3x3', color: '#4F46E5', folder: 'CFOP', createTime: '' },
      { id: 4, name: 'PLL', desc: '', type: 'builtIn', sort: 3, cubeMode: '3x3', color: '#9333EA', folder: 'CFOP', createTime: '' },
      { id: 5, name: '桥式 (Roux)', desc: '', type: 'builtIn', sort: 4, cubeMode: '3x3', color: '#D97706', createTime: '' }
    ]

    const wrapper = mount(DesktopSidebar, {
      global: { plugins: [pinia, router], stubs: { teleport: true } }
    })

    expect(wrapper.find('[data-testid="sidebar-folder"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="sidebar-folder"]').text()).toContain('CFOP')
    expect(wrapper.find('[data-testid="sidebar-folder"]').text()).toContain('F2L')
    const cfopFolderBtn = wrapper.find('[data-testid="sidebar-folder"] > button')
    expect(cfopFolderBtn.attributes('data-glass-no-drag')).toBeDefined()
    expect(wrapper.find('[data-testid="sidebar-folder"] .cb-accordion-grid').attributes('data-open')).toBe('true')
    await cfopFolderBtn.trigger('click')
    expect(wrapper.find('[data-testid="sidebar-folder"] .cb-accordion-grid').attributes('data-open')).toBe('false')
    await cfopFolderBtn.trigger('click')
    expect(wrapper.find('[data-testid="sidebar-folder"] .cb-accordion-grid').attributes('data-open')).toBe('true')
    expect(wrapper.text()).toContain('桥式 (Roux)')
    expect(wrapper.find('[data-testid="sidebar-theme-toggle"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="sidebar-theme-toggle"]').attributes('aria-label')).toBeTruthy()
    expect(wrapper.find('[data-testid="sidebar-locale-toggle"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="sidebar-collapse-btn"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="primary-nav-library"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="primary-nav-timer"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="primary-nav-smart-cube"]').exists()).toBe(true)

    // Bilingual zh-CN <-> en-US live switching via sidebar toggle
    expect(wrapper.find('[data-testid="primary-nav-library"]').text()).toContain('公式库')
    await wrapper.find('[data-testid="sidebar-locale-toggle"]').trigger('click')
    await flushPromises()
    expect(document.documentElement.lang).toBe('en-US')
    expect(wrapper.find('[data-testid="primary-nav-library"]').text()).toContain('Library')
    expect(wrapper.find('[data-testid="primary-nav-timer"]').text()).toContain('Timer')
    expect(wrapper.find('[data-testid="primary-nav-smart-cube"]').text()).toContain('Smart Cube')
    expect(wrapper.text()).toContain('Beginner LBL')
    expect(wrapper.text()).toContain('Roux Method')

    // Switch back to Chinese
    await wrapper.find('[data-testid="sidebar-locale-toggle"]').trigger('click')
    await flushPromises()
    expect(document.documentElement.lang).toBe('zh-CN')
    expect(wrapper.find('[data-testid="primary-nav-library"]').text()).toContain('公式库')

    await wrapper.find('[data-testid="primary-nav-timer"]').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/timer')
    await wrapper.find('[data-testid="primary-nav-smart-cube"]').trigger('click')
    await flushPromises()
    expect(router.currentRoute.value.path).toBe('/smart-cube')
    expect(wrapper.text()).not.toContain('纯白')
    expect(wrapper.text()).not.toContain('纯黑')
  })

  it('SmartCubeView renders multi-brand CubeBridge studio, 54-sticker net, World Records, and virtual cube moves; AboutView renders Linux uninstall guide', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const smartRouter = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', component: { template: '<div />' } },
        { path: '/smart-cube', component: { template: '<div />' } }
      ]
    })
    await smartRouter.push('/smart-cube')
    await smartRouter.isReady()
    const smartStore = useSmartCubeStore()

    const smartWrapper = mount(SmartCubeView, {
      global: { plugins: [pinia, smartRouter], stubs: { teleport: true } }
    })
    expect(smartWrapper.text()).toContain('智能魔方')
    expect(smartWrapper.text()).toContain('GAN Gen2')
    expect(smartWrapper.text()).toContain('魔域 MHC')
    expect(smartWrapper.text()).toContain('奇艺 QYSC')
    expect(smartWrapper.text()).toContain('54 色实时展开图')
    expect(smartWrapper.find('[data-testid="studio-tab-records"]').exists()).toBe(false)
    expect(smartWrapper.text()).not.toContain('世界纪录测试案例与自定义复原')
    expect(smartWrapper.text()).not.toContain('虚拟魔方')
    // Platform-isolated Smart Cube connection tutorial opens as a secondary modal (Linux-only on desktop)
    expect(smartWrapper.find('[data-testid="smartcube-guide-panel"]').exists()).toBe(false)
    await smartWrapper.find('button[data-testid="toggle-guide-btn"]').trigger('click')
    expect(smartWrapper.find('[data-testid="smartcube-guide-panel"]').exists()).toBe(true)
    expect(smartWrapper.find('[data-testid="guide-content-linux"]').exists()).toBe(true)
    expect(smartWrapper.find('[data-testid="guide-content-android"]').exists()).toBe(false)
    expect(smartWrapper.find('[data-testid="guide-tab-android"]').exists()).toBe(false)
    await smartWrapper.find('button[data-testid="smartcube-guide-close-btn"]').trigger('click')
    expect(smartWrapper.find('[data-testid="smartcube-guide-panel"]').exists()).toBe(false)
    expect(smartWrapper.text()).not.toContain('或打开 ESP32 CubeBridge 网关电源')
    expect(smartWrapper.text()).not.toContain('蓝牙连手机')
    expect(smartWrapper.text()).not.toContain('蓝牙连接手机')
    expect(smartWrapper.text()).not.toContain('参考面：')

    // Default tab is AI Analysis when API is NOT configured -> must show clear warning & refuse local offline report
    await flushPromises()
    expect(smartWrapper.find('[data-testid="ai-analysis-panel"]').exists()).toBe(true)
    expect(smartWrapper.find('[data-testid="ai-unconfigured-notice"]').exists()).toBe(true)
    expect(smartWrapper.find('[data-testid="ai-model-config-card"]').exists()).toBe(true)
    expect(smartWrapper.find('[data-testid="ai-fetch-models-btn"]').exists()).toBe(true)
    expect(smartWrapper.find('[data-testid="ai-thinking-high"]').exists()).toBe(true)

    smartStore.loadSolveDraft({
      presetId: 'live-solve',
      title: '我的 3×3 实测复原',
      scramble: "R U R' U'",
      solution: "U R U' R' F R U R' U' F'",
      durationMs: 8420
    })
    await flushPromises()

    await smartWrapper.find('button[data-testid="run-ai-analysis-btn"]').trigger('click')
    await flushPromises()
    expect(smartWrapper.find('[data-testid="ai-error-banner"]').exists()).toBe(true)
    expect(smartWrapper.find('[data-testid="ai-report-modal"]').exists()).toBe(false)

    // Mock configured external LLM API -> fetch gateway models & open wide L1-L3 report modal + verify 0ms cache
    let aiCallCount = 0
    window.cubebaseAPI = {
      exportJsonFile: async () => ({ canceled: true }),
      importJsonFile: async () => ({ canceled: true }),
      exportBinaryFile: async () => ({ canceled: true }),
      fetchAiModels: async () => ({
        ok: true,
        models: [{ id: 'deepseek-reasoner' }, { id: 'deepseek-chat' }]
      }),
      runAiCompletion: async () => {
        aiCallCount += 1
        return {
          ok: true,
          model: 'deepseek-reasoner',
          protocol: 'openai-compat',
          thinkingDepth: 'high',
          latencyMs: 850,
          reasoningContent: '模型内部推理链：分析 F2L 停顿与手法连贯度。',
          content: JSON.stringify({
            l1Insight: 'F2L 阶段耗时紧凑，观察停顿极短。',
            l2Insight: '无回退错误，整体连贯度极高。',
            l3Summary: '表现非常出色，可进一步尝试多角度无换手 F2L。',
            alternativeSolution: {
              phaseLabel: 'F2L 尾槽',
              originalMoves: "R U R' U'",
              suggestedMoves: "U R U' R'",
              explanation: '减少一次顶层调整'
            },
            optimizationTips: [{ phase: 'f2l', title: '后槽优先', detail: '先做后槽保视野', impact: 'high' }],
            targetedDrills: [{ title: 'F2L 盲入训练', targetModule: 'F2L', reason: '提升预判', goal: '每天 20 组' }]
          })
        }
      },
      getAppInfo: async () => ({ appName: '素魔 (SuMo)', version: '1.11.0', platform: 'linux', isElectron: true }),
      openExternalUrl: async () => ({ ok: true })
    }

    await smartWrapper.find('button[data-testid="ai-fetch-models-btn"]').trigger('click')
    await flushPromises()
    expect(smartWrapper.find('[data-testid="ai-models-modal"]').exists()).toBe(true)
    expect(smartWrapper.find('[data-testid="ai-fetched-models-select"]').exists()).toBe(true)

    smartStore.aiConfig = {
      ...smartStore.aiConfig,
      enabled: true,
      model: 'deepseek-reasoner',
      thinkingDepth: 'high',
      hasApiKey: true,
      maskedApiKey: 'sk-1••••9999'
    }
    smartStore.aiConfigLoaded = true
    await flushPromises()

    await smartWrapper.find('button[data-testid="run-ai-analysis-btn"]').trigger('click')
    await flushPromises()
    expect(aiCallCount).toBe(1)
    expect(smartWrapper.find('[data-testid="ai-report-modal"]').exists()).toBe(true)
    expect(smartWrapper.find('[data-testid="ai-l1-section"]').exists()).toBe(true)
    expect(smartWrapper.find('[data-testid="ai-l2-section"]').exists()).toBe(true)
    expect(smartWrapper.find('[data-testid="ai-l3-section"]').exists()).toBe(true)
    expect(smartWrapper.find('[data-testid="ai-thinking-trace"]').exists()).toBe(true)
    expect(smartWrapper.find('[data-testid="ai-alt-solution"]').exists()).toBe(true)
    expect(smartWrapper.find('[data-testid="ai-copy-md-btn"]').exists()).toBe(true)

    // Second click on same solve hits 0ms in-memory cache without re-invoking API
    await smartWrapper.find('button[data-testid="ai-modal-close-btn"]').trigger('click')
    await flushPromises()
    await smartWrapper.find('button[data-testid="run-ai-analysis-btn"]').trigger('click')
    await flushPromises()
    expect(aiCallCount).toBe(1)
    expect(smartWrapper.find('[data-testid="ai-cache-badge"]').exists()).toBe(true)

    // Clicking Re-analyze forces a fresh LLM call bypassing cache
    await smartWrapper.find('button[data-testid="ai-reanalyze-btn"]').trigger('click')
    await flushPromises()
    expect(aiCallCount).toBe(2)
    delete window.cubebaseAPI

    // Switch to Video Export tab (Tab 2)
    await smartWrapper.find('button[data-testid="studio-tab-export"]').trigger('click')
    expect(smartWrapper.find('[data-testid="video-export-panel"]').exists()).toBe(true)
    expect(smartWrapper.text()).toContain('横屏 16:9')
    expect(smartWrapper.text()).toContain('竖屏 9:16')

    // Switch to Phone Gyro tab (Tab 3) & verify offline QR code rendering when active
    await smartWrapper.find('button[data-testid="studio-tab-phone"]').trigger('click')
    expect(smartWrapper.find('[data-testid="phone-test-panel"]').exists()).toBe(true)
    expect(smartWrapper.find('[data-testid="latency-monitor"]').exists()).toBe(true)
    smartStore.phoneBridgeInfo = {
      running: true,
      protocol: 'https',
      port: 18765,
      urls: ['https://192.168.1.50:18765'],
      adbCommand: 'adb reverse tcp:18765 tcp:18765'
    }
    await flushPromises()
    const qrImg = smartWrapper.find('[data-testid="phone-qr-card"] img')
    expect(qrImg.exists()).toBe(true)
    expect(qrImg.attributes('src')?.startsWith('data:image/svg+xml')).toBe(true)
    smartStore.phoneBridgeInfo = { running: false, protocol: 'https', port: 0, urls: [], adbCommand: '' }

    // Toggle smart cube connection tutorial panel
    expect(smartWrapper.find('[data-testid="smartcube-guide-panel"]').exists()).toBe(false)
    await smartWrapper.find('button[data-testid="toggle-guide-btn"]').trigger('click')
    expect(smartWrapper.find('[data-testid="smartcube-guide-panel"]').exists()).toBe(true)
    expect(smartWrapper.find('[data-testid="smartcube-guide-panel"]').text()).toContain('智能魔方连接教程（Linux 端）')
    expect(smartWrapper.find('[data-testid="smartcube-guide-panel"]').text()).not.toContain('安卓端')

    // Clicking Connect Bluetooth when Bluetooth is OFF shows clear visible warning banner
    window.cubebaseAPI = {
      exportJsonFile: async () => ({ canceled: true }),
      importJsonFile: async () => ({ canceled: true }),
      exportBinaryFile: async () => ({ canceled: true }),
      checkBluetoothStatus: async () => ({
        available: false,
        hasAdapter: true,
        powered: false,
        blocked: false,
        message: '电脑蓝牙未开启：请先在系统设置 / 顶部状态栏打开蓝牙开关，然后再点击连接。'
      }),
      getAppInfo: async () => ({ appName: '素魔 (SuMo)', version: '1.11.0', platform: 'linux', isElectron: true }),
      openExternalUrl: async () => ({ ok: true })
    }
    await smartWrapper.find('button[data-testid="connect-ble-cube-btn"]').trigger('click')
    await flushPromises()
    expect(smartWrapper.find('[data-testid="smartcube-error-banner"]').exists()).toBe(true)
    expect(smartWrapper.find('[data-testid="smartcube-error-banner"]').text()).toContain('电脑蓝牙未开启')
    delete window.cubebaseAPI

    // Connect virtual smart cube and send manual move
    smartStore.connectVirtualCube()
    await flushPromises()
    expect(smartStore.isConnected).toBe(true)
    smartStore.triggerManualMove('R')
    await flushPromises()
    expect(smartStore.lastMoveToken).toBe('R')
    expect(smartStore.moveLog.length).toBeGreaterThanOrEqual(1)
    smartWrapper.unmount()

    const aboutWrapper = mount(AboutView, { global: { plugins: [pinia] } })
    const uninstallSection = aboutWrapper.find('[data-testid="uninstall-guide"]')
    expect(uninstallSection.exists()).toBe(true)
    const cmdText = aboutWrapper.find('[data-testid="uninstall-command"]').text()
    expect(cmdText).toContain('pkill -x sumo-cube')
    expect(cmdText).toContain('sudo apt purge -y sumo-cube')
    expect(cmdText).toContain('update-alternatives --remove-all sumo-cube')
    expect(cmdText).toContain('~/.config/sumo-cube')
    expect(cmdText).toContain('~/.cache/sumo-cube')
    expect(uninstallSection.text()).not.toContain('sudo apt remove')
    expect(uninstallSection.text()).not.toContain('不保留任何数据')
    expect(aboutWrapper.text()).not.toContain('liquid-glass-react')

    // Only clicking Copy triggers the data-not-preserved warning prompt
    const ui = useUiStore()
    const writeTextSpy = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: writeTextSpy },
      configurable: true
    })
    const copyClick = aboutWrapper.find('button[data-testid="copy-uninstall-btn"]').trigger('click')
    await flushPromises()
    expect(ui.confirmState.visible).toBe(true)
    expect(ui.confirmState.options.message).toContain('不保留任何数据')
    ui.resolveConfirm(true)
    await copyClick
    await flushPromises()
    expect(writeTextSpy).toHaveBeenCalledWith(cmdText)
    aboutWrapper.unmount()

    // AboutView adapts cleanly to Windows (win32) with PowerShell cleanup command & preserves attribution
    const bridgeMod = await import('@/utils/platformBridge')
    const winSpy = vi.spyOn(bridgeMod.platformBridge, 'getAppInfo').mockResolvedValueOnce({
      appName: '素魔 (SuMo)',
      version: '1.11.0',
      platform: 'win32',
      electronVersion: '33.2.1',
      isElectron: true
    })
    const winAboutWrapper = mount(AboutView, { global: { plugins: [pinia] } })
    await flushPromises()
    expect(winAboutWrapper.find('[data-testid="uninstall-guide"]').text()).toContain('Windows 彻底卸载')
    expect(winAboutWrapper.find('[data-testid="uninstall-command"]').text()).toContain('Remove-Item -Recurse -Force')
    expect(winAboutWrapper.find('[data-testid="uninstall-guide"]').text()).not.toContain('sudo apt purge')
    expect(winAboutWrapper.find('[data-testid="uninstall-guide"]').text()).not.toContain('不保留任何数据')
    expect(winAboutWrapper.text()).toContain('Kidd-ing / CubeBase')
    winAboutWrapper.unmount()
    winSpy.mockRestore()
  })

  it('Cube3DPlayer provides fixed reference orientation controls, view lock, and one-click reference reset, while SettingsView has no Liquid Glass toggles', async () => {
    localStorage.clear()
    const pinia = createPinia()
    setActivePinia(pinia)

    const wrapper = mount(Cube3DPlayer, {
      props: {
        formula: "R U R' U'",
        mode: '3x3'
      },
      global: { plugins: [pinia] }
    })

    expect(wrapper.find('button[data-testid="cube3d-ref-toggle"]').exists()).toBe(true)
    expect(wrapper.find('button[data-testid="cube3d-reset-ref-btn"]').exists()).toBe(true)
    expect(wrapper.find('button[data-testid="cube3d-lock-view-btn"]').exists()).toBe(true)
    expect(wrapper.find('button[data-testid="cube3d-maglev-xray-btn"]').exists()).toBe(true)
    await wrapper.find('button[data-testid="cube3d-maglev-xray-btn"]').trigger('click')
    expect(wrapper.find('button[data-testid="cube3d-maglev-xray-btn"]').text()).toContain('开')
    expect(wrapper.text()).toContain('正面 F')

    // Simulate dragging away from default orientation -> drifted alert banner appears
    const canvas = wrapper.find('canvas[data-testid="cube3d-canvas"]')
    await canvas.trigger('pointerdown', { clientX: 100, clientY: 100, pointerId: 1 })
    await canvas.trigger('pointermove', { clientX: 210, clientY: 140, pointerId: 1 })
    await canvas.trigger('pointerup', { clientX: 210, clientY: 140, pointerId: 1 })
    expect(wrapper.find('button[data-testid="cube3d-reset-ref-banner"]').exists()).toBe(true)

    // Clicking one-click reset reference restores canonical orientation and hides drift banner
    await wrapper.find('button[data-testid="cube3d-reset-ref-banner"]').trigger('click')
    expect(wrapper.find('button[data-testid="cube3d-reset-ref-banner"]').exists()).toBe(false)

    // Locking view prevents subsequent pointer drags from rotating away
    await wrapper.find('button[data-testid="cube3d-lock-view-btn"]').trigger('click')
    await canvas.trigger('pointerdown', { clientX: 100, clientY: 100, pointerId: 2 })
    await canvas.trigger('pointermove', { clientX: 240, clientY: 180, pointerId: 2 })
    await canvas.trigger('pointerup', { clientX: 240, clientY: 180, pointerId: 2 })
    expect(wrapper.find('button[data-testid="cube3d-reset-ref-banner"]').exists()).toBe(false)

    // SettingsView keeps Light/Dark toggle in sidebar, omits legacy CSS material toggles, and exposes WebGL2 Liquid Glass edge optical presets
    const settingsWrapper = mount(SettingsView, { global: { plugins: [pinia] } })
    await flushPromises()
    expect(settingsWrapper.text()).not.toContain('界面明暗模式')
    expect(settingsWrapper.text()).not.toContain('Paper Light')
    expect(settingsWrapper.text()).not.toContain('Graphite Dark')
    expect(settingsWrapper.find('[data-testid="glass-edge-effect-group"]').exists()).toBe(true)
    expect(settingsWrapper.find('[data-testid="glass-edge-effect-clean"]').exists()).toBe(true)
    expect(settingsWrapper.find('[data-testid="glass-edge-effect-accent"]').exists()).toBe(true)
    expect(settingsWrapper.find('[data-testid="glass-edge-effect-wca"]').exists()).toBe(false)
    expect(settingsWrapper.find('[data-testid="liquid-hue-copy-btn"]').exists()).toBe(false)
    expect(settingsWrapper.find('[data-testid="liquid-hue-hex-badge"]').exists()).toBe(true)
    expect(settingsWrapper.text()).not.toContain('无 CORS 限制')
    expect(settingsWrapper.text()).toContain('字体颜色调节')
    expect(settingsWrapper.text()).toContain('高亮字色')
    expect(settingsWrapper.find('[data-testid="liquid-hue-slider"]').exists()).toBe(true)
    expect(settingsWrapper.find('[data-testid="accent-mono-toggle"]').exists()).toBe(true)
    expect(settingsWrapper.find('[data-testid="liquid-hue-readout"]').text()).toContain('211°')
    expect(settingsWrapper.find('[data-testid="theme-transition-style-wave"]').exists()).toBe(true)
    expect(settingsWrapper.find('[data-testid="theme-transition-style-band"]').exists()).toBe(true)
    expect(settingsWrapper.find('[data-testid="theme-transition-style-classic"]').exists()).toBe(false)

    // Dragging the anime perspective elastic hue slider updates accentTheme to custom & advances accentHue
    const hueTrackEl = settingsWrapper.find('[data-testid="liquid-hue-track"]')
    expect(hueTrackEl.exists()).toBe(true)
    vi.spyOn(hueTrackEl.element, 'getBoundingClientRect').mockReturnValue({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      width: 300,
      height: 170,
      right: 300,
      bottom: 170,
      toJSON: () => ({})
    } as DOMRect)
    await hueTrackEl.trigger('pointerdown', { button: 0, clientX: 250, clientY: 105, pointerId: 1, pointerType: 'mouse' })
    window.dispatchEvent(new MouseEvent('pointerup', { clientX: 250, clientY: 105 }))
    await flushPromises()
    expect(useSettingStore().accentTheme).toBe('custom')
    expect(useSettingStore().accentHue).toBeGreaterThan(260)
    expect(settingsWrapper.find('[data-testid="settings-ai-section"]').exists()).toBe(true)
    expect(settingsWrapper.find('[data-testid="ai-model-config-card"]').exists()).toBe(true)
    // Custom protocol picker opens as liquid-glass secondary modal without native Android WebView <select>
    expect(settingsWrapper.find('[data-testid="ai-model-config-card"] select').exists()).toBe(false)
    await settingsWrapper.find('button[data-testid="ai-protocol-select"]').trigger('click')
    await flushPromises()
    expect(document.body.querySelector('[data-testid="ai-protocol-modal"]')).not.toBeNull()
    expect(document.body.querySelector('[data-testid="ai-protocol-menu"]')).not.toBeNull()
    // Under DeepSeek preset, local Ollama option is hidden
    expect(document.body.querySelector('[data-testid="ai-protocol-option-ollama"]')).toBeNull()
    document.body.querySelector<HTMLButtonElement>('button[data-testid="ai-protocol-option-anthropic"]')?.click()
    await flushPromises()
    expect(document.body.querySelector('[data-testid="ai-protocol-menu"]')).toBeNull()
    expect(settingsWrapper.find('button[data-testid="ai-protocol-select"]').text()).toContain('Claude Anthropic')
    // Thinking Depth bar uses GlassLens liquid glass host
    expect(settingsWrapper.find('[data-testid="ai-thinking-group"][data-glass-host]').exists()).toBe(true)
    expect(settingsWrapper.find('[data-testid="ai-thinking-group"] [data-glass-lens-canvas]').exists()).toBe(true)
    // Letter move icon mapping is collapsed by default and toggles cleanly on click
    expect(settingsWrapper.find('[data-testid="letter-map-toggle"]').exists()).toBe(true)
    expect(settingsWrapper.find('[data-testid="letter-map-grid"]').exists()).toBe(false)
    await settingsWrapper.find('button[data-testid="letter-map-toggle"]').trigger('click')
    expect(settingsWrapper.find('[data-testid="letter-map-grid"]').exists()).toBe(true)
    await settingsWrapper.find('button[data-testid="letter-map-toggle"]').trigger('click')
    expect(settingsWrapper.find('[data-testid="letter-map-grid"]').exists()).toBe(false)

    // Secondary Reset Formula Library modal defaults to specific current mode (never reset-all) and supports toggling specific modes or all
    expect(settingsWrapper.find('button[data-testid="settings-reset-library-btn"]').exists()).toBe(true)
    await settingsWrapper.find('button[data-testid="settings-reset-library-btn"]').trigger('click')
    await flushPromises()
    expect(document.body.querySelector('[data-testid="settings-reset-modal"]')).not.toBeNull()
    expect(document.body.querySelector('[data-testid="reset-modal-confirm-btn"]')?.textContent).toContain('三阶')
    expect(document.body.querySelector('[data-testid="reset-modal-confirm-btn"]')?.textContent).not.toContain('全部')
    document.body.querySelector<HTMLButtonElement>('[data-testid="reset-mode-4x4"]')?.click()
    await flushPromises()
    expect(document.body.querySelector('[data-testid="reset-modal-confirm-btn"]')?.textContent).toContain('2 个阶数')
    document.body.querySelector<HTMLButtonElement>('[data-testid="reset-scope-all"]')?.click()
    await flushPromises()
    expect(document.body.querySelector('[data-testid="reset-modal-confirm-btn"]')?.textContent).toContain('确认重置全部')
    document.body.querySelector<HTMLButtonElement>('[data-testid="reset-modal-cancel-btn"]')?.click()
    await flushPromises()
    expect(document.body.querySelector('[data-testid="settings-reset-modal"]')).toBeNull()

    expect(settingsWrapper.find('[data-testid="language-settings"]').exists()).toBe(true)
    expect(settingsWrapper.find('[data-testid="settings-pane-nav"]').exists()).toBe(true)
    expect(settingsWrapper.find('[data-testid="mascot-visible-toggle"]').exists()).toBe(true)

    // macOS Settings segmented pane filter switches visibility cleanly and restores All
    await settingsWrapper.find('button[data-testid="settings-pane-ai"]').trigger('click')
    await flushPromises()
    expect(settingsWrapper.find('[data-testid="settings-ai-section"]').isVisible()).toBe(true)
    expect(settingsWrapper.find('[data-testid="language-settings"]').exists()).toBe(false)
    await settingsWrapper.find('button[data-testid="settings-pane-all"]').trigger('click')
    await flushPromises()
    expect(settingsWrapper.find('[data-testid="language-settings"]').exists()).toBe(true)

    // Language switch inside SettingsView (zh-CN -> en-US -> zh-CN) including typography & accents
    const settingsStore = useSettingStore()
    await settingsWrapper.find('button[data-testid="locale-en-US"]').trigger('click')
    await flushPromises()
    expect(settingsStore.locale).toBe('en-US')
    expect(settingsWrapper.text()).toContain('Settings, Theme & Data')
    expect(settingsWrapper.text()).toContain('Minimal Mono')
    expect(settingsWrapper.text()).toContain('System Default')
    expect(settingsWrapper.text()).toContain('Apple Font')
    expect(settingsWrapper.text()).toContain('Kaiti Brush')
    expect(settingsWrapper.text()).toContain('Cursive Script')
    expect(settingsWrapper.text()).toContain('Songti Serif')
    expect(settingsWrapper.text()).toContain('Live Typography Preview')
    expect(settingsWrapper.text()).toContain('Small 14px')
    expect(settingsWrapper.text()).toContain('Compact 16px')
    expect(settingsWrapper.text()).not.toContain('系统默认')
    expect(settingsWrapper.text()).not.toContain('楷书字体')
    expect(settingsWrapper.text()).not.toContain('实时排版预览')
    expect(settingsWrapper.text()).not.toContain('极简黑白 Mono')
    await settingsWrapper.find('button[data-testid="locale-zh-CN"]').trigger('click')
    await flushPromises()
    expect(settingsStore.locale).toBe('zh-CN')
    expect(settingsWrapper.text()).toContain('设置、主题与数据管理')

    // Typography & Font Adjustment controls (Unified LiquidGlassSlider with vertical-scroll touch protection)
    expect(settingsWrapper.find('[data-testid="typography-settings"]').exists()).toBe(true)
    const uiSliderCard = settingsWrapper.find('[data-testid="font-ui-slider"]')
    expect(uiSliderCard.exists()).toBe(true)
    await settingsWrapper.find('button[data-testid="font-ui-preset-18"]').trigger('click')
    expect(settingsStore.uiFontSize).toBe(18)
    expect(document.documentElement.style.fontSize).toBe('18px')

    const formulaSliderCard = settingsWrapper.find('[data-testid="font-formula-slider"]')
    expect(formulaSliderCard.exists()).toBe(true)
    await settingsWrapper.find('button[data-testid="font-formula-preset-28"]').trigger('click')
    expect(settingsStore.formulaFontSize).toBe(28)
    expect(document.documentElement.style.getPropertyValue('--cb-formula-font-size')).toBe('28px')

    // Scroll-safe touch guard: vertical swipe over GravityFontSlider must NOT mutate font size
    const uiTrack = uiSliderCard.find('[data-testid="gravity-font-slider-track"]')
    vi.spyOn(uiTrack.element, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      right: 240,
      bottom: 84,
      width: 240,
      height: 84,
      x: 0,
      y: 0,
      toJSON: () => ({})
    })
    await uiTrack.trigger('pointerdown', { button: 0, pointerType: 'touch', clientX: 60, clientY: 200, pointerId: 3 })
    window.dispatchEvent(Object.assign(new MouseEvent('pointermove', { clientX: 62, clientY: 250 }), { pointerType: 'touch', pointerId: 3 }))
    window.dispatchEvent(Object.assign(new MouseEvent('pointerup', { clientX: 62, clientY: 250 }), { pointerType: 'touch', pointerId: 3 }))
    await flushPromises()
    expect(settingsStore.uiFontSize).toBe(18)

    // Overload pouch physics: reaching max font size activates overloaded drop-off state, dragging back restores track
    await settingsWrapper.find('button[data-testid="font-ui-preset-20"]').trigger('click')
    await flushPromises()
    expect(settingsStore.uiFontSize).toBe(20)
    expect(uiSliderCard.attributes('data-overloaded')).toBe('true')

    // Deferred commit: dragging UI font slider updates readout live WITHOUT mutating root fontSize mid-drag; commits cleanly on release
    await uiTrack.trigger('pointerdown', { button: 0, pointerType: 'mouse', clientX: 40, clientY: 20, pointerId: 4 })
    await flushPromises()
    expect(uiSliderCard.attributes('data-overloaded')).toBe('false')
    expect(settingsStore.uiFontSize).toBe(20)
    expect(document.documentElement.style.fontSize).toBe('20px')
    window.dispatchEvent(Object.assign(new MouseEvent('pointerup', { clientX: 40, clientY: 20 }), { pointerType: 'mouse', pointerId: 4 }))
    await flushPromises()
    expect(settingsStore.uiFontSize).toBeLessThan(18)
    expect(document.documentElement.style.fontSize).toBe(`${settingsStore.uiFontSize}px`)

    expect(settingsWrapper.find('button[data-testid="font-family-system"]').exists()).toBe(true)
    expect(settingsWrapper.find('button[data-testid="font-family-apple"]').exists()).toBe(true)
    expect(settingsWrapper.find('button[data-testid="font-family-kaiti"]').exists()).toBe(true)
    expect(settingsWrapper.find('button[data-testid="font-family-cursive"]').exists()).toBe(true)
    expect(settingsWrapper.find('button[data-testid="font-family-songti"]').exists()).toBe(true)
    expect(settingsWrapper.find('button[data-testid="font-family-mono"]').exists()).toBe(false)

    await settingsWrapper.find('button[data-testid="font-family-kaiti"]').trigger('click')
    expect(settingsStore.fontFamilyPreset).toBe('kaiti')
    expect(document.documentElement.getAttribute('data-font-family')).toBe('kaiti')

    // Top-right About button & MobileLibraryHeader top-left brand icon both open the global animated secondary About modal
    const uiStore = useUiStore()
    const aboutModalHost = mount(
      {
        components: { AboutModal },
        setup: () => ({ ui: uiStore }),
        template: '<AboutModal v-model="ui.aboutOpen" />'
      },
      { global: { plugins: [pinia] } }
    )
    await settingsWrapper.find('button[data-testid="settings-about-btn"]').trigger('click')
    await flushPromises()
    expect(uiStore.aboutOpen).toBe(true)
    expect(document.body.querySelector('[data-testid="about-secondary-modal"]')).not.toBeNull()
    const closeAboutBtn = document.body.querySelector<HTMLButtonElement>('[data-testid="about-modal-close"]')
    closeAboutBtn?.click()
    await flushPromises()
    expect(uiStore.aboutOpen).toBe(false)
    expect(document.body.querySelector('[data-testid="about-secondary-modal"]')).toBeNull()

    const mobileHeaderWrapper = mount(MobileLibraryHeader, { global: { plugins: [pinia] } })
    await mobileHeaderWrapper.find('button[data-testid="mobile-brand-about-btn"]').trigger('click')
    await flushPromises()
    expect(uiStore.aboutOpen).toBe(true)
    expect(document.body.querySelector('[data-testid="about-secondary-modal"]')).not.toBeNull()
    uiStore.closeAbout()
    await flushPromises()
    mobileHeaderWrapper.unmount()
    aboutModalHost.unmount()

    await settingsWrapper.find('button[data-testid="font-reset-btn"]').trigger('click')
    expect(settingsStore.uiFontSize).toBe(16)
    expect(settingsStore.formulaFontSize).toBe(19)
    expect(settingsStore.fontFamilyPreset).toBe('system')
  })

  it('TimerView uses press-to-ready and release-to-start timing without legacy mode toggles, and supports custom key rebinding', async () => {
    localStorage.clear()
    const pinia = createPinia()
    setActivePinia(pinia)
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', component: { template: '<div />' } },
        { path: '/timer', component: { template: '<div />' } },
        { path: '/smart-cube', component: { template: '<div />' } }
      ]
    })
    await router.push('/timer')
    await router.isReady()
    const settings = useSettingStore()

    expect(settings.timerTriggerKey).toBe('Space')
    const wrapper = mount(TimerView, { global: { plugins: [pinia, router] } })
    await flushPromises()

    expect(wrapper.find('[data-testid="timer-mode-instant"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="timer-mode-hold"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="timer-display"]').text()).toBe('0.00')
    expect(wrapper.find('[data-testid="timer-water-tank-canvas"]').exists()).toBe(true)
    // Date picker is removed from the Timer stage and appears ONLY in Analytics (统计概览)
    expect(wrapper.find('[data-testid="timer-date-header"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="timer-date-filter"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="timer-new-scramble-btn"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="timer-scramble"]').classes()).not.toContain('select-all')
    expect(wrapper.find('[data-testid="timer-mode-2x2"]').exists()).toBe(true)
    await wrapper.find('[data-testid="timer-mode-2x2"]').trigger('click')
    expect(wrapper.find('[data-testid="timer-mode-2x2"]').attributes('aria-checked')).toBe('true')
    await wrapper.find('[data-testid="timer-mode-3x3"]').trigger('click')
    expect(wrapper.find('[data-testid="timer-mode-3x3"]').attributes('aria-checked')).toBe('true')

    // Analytics dashboard tab renders Spiral Desk Flip Calendar date picker, KPI sparklines, heatmap, consistency timeline, and per-mode breakdown
    await wrapper.find('[data-testid="timer-tab-stats"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="timer-stats-dashboard"]').exists()).toBe(true)
    const statsDateBtn = wrapper.find('[data-testid="timer-date-header"]')
    expect(statsDateBtn.exists()).toBe(true)
    expect(statsDateBtn.text()).toMatch(/\d{4}年\d{2}月\d{2}日/)

    // Clicking date pill inside Analytics opens the Neumorphic Week/Month Sliding Calendar modal
    await statsDateBtn.trigger('click')
    await flushPromises()
    const cal = document.body.querySelector('[data-testid="glass-date-reel"]')
    expect(cal).not.toBeNull()
    expect(cal?.querySelector('[data-testid="calendar-hero-day"]')).not.toBeNull()
    expect(cal?.querySelectorAll('[data-testid="calendar-day-btn"]').length).toBe(7)

    // Switch Week -> Month view expands the recessed well to full month grid
    cal?.querySelector<HTMLButtonElement>('[data-testid="calendar-mode-month"]')?.click()
    await flushPromises()
    const monthDayBtns = cal?.querySelectorAll<HTMLButtonElement>('[data-testid="calendar-day-btn"]') ?? []
    expect(monthDayBtns.length).toBeGreaterThanOrEqual(28)
    monthDayBtns[0]?.click()
    await flushPromises()

    // Switch back Month -> Week view
    cal?.querySelector<HTMLButtonElement>('[data-testid="calendar-mode-week"]')?.click()
    await flushPromises()
    expect(cal?.querySelectorAll('[data-testid="calendar-day-btn"]').length).toBe(7)

    const confirmBtn = cal?.querySelector<HTMLButtonElement>('[data-testid="date-reel-preset-confirm"]')
    expect(confirmBtn).not.toBeNull()
    confirmBtn?.click()
    await flushPromises()
    expect(wrapper.find('[data-testid="timer-date-header"]').attributes('data-value')).not.toBe('all')
    expect(document.body.querySelector('[data-testid="glass-date-reel"]')).toBeNull()

    await wrapper.find('[data-testid="timer-date-header"]').trigger('click')
    await flushPromises()
    document.body.querySelector<HTMLButtonElement>('[data-testid="date-reel-preset-all"]')?.click()
    await flushPromises()
    expect(wrapper.find('[data-testid="timer-date-header"]').attributes('data-value')).toBe('all')
    expect(document.body.querySelector('[data-testid="glass-date-reel"]')).toBeNull()
    expect(wrapper.find('[data-testid="stats-heatmap-card"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="stats-timeline-card"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="stats-per-mode-card"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="per-mode-3d-canvas"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="per-mode-view-3d"]').attributes('aria-checked')).toBe('true')
    await wrapper.find('[data-testid="per-mode-view-flat"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="per-mode-view-flat"]').attributes('aria-checked')).toBe('true')
    await wrapper.find('[data-testid="per-mode-legend-3x3"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="per-mode-legend-3x3"]').attributes('data-focused')).toBe('true')
    await wrapper.find('[data-testid="per-mode-legend-3x3"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="per-mode-legend-3x3"]').attributes('data-focused')).toBe('false')
    expect(wrapper.find('[data-testid="stats-demo-toggle"]').exists()).toBe(false)

    // Verify Android/mobile fanned 3.5" floppy KPI deck stacks 3 cards and cycles/brings cards to front on tap
    const origWidth = window.innerWidth
    try {
      Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 390 })
      window.dispatchEvent(new Event('resize'))
      await flushPromises()
      expect(wrapper.find('[data-testid="stats-kpi-card-total"]').attributes('data-slot')).toBe('0')
      expect(wrapper.find('[data-testid="stats-kpi-card-best"]').attributes('data-slot')).toBe('1')
      expect(wrapper.find('[data-testid="stats-kpi-card-mean"]').attributes('data-slot')).toBe('2')

      // Tapping a peeking rear card brings it cleanly to slot 0
      await wrapper.find('[data-testid="stats-kpi-card-best"]').trigger('click')
      await flushPromises()
      expect(wrapper.find('[data-testid="stats-kpi-card-best"]').attributes('data-slot')).toBe('0')
      expect(wrapper.find('[data-testid="stats-kpi-card-mean"]').attributes('data-slot')).toBe('1')
      expect(wrapper.find('[data-testid="stats-kpi-card-total"]').attributes('data-slot')).toBe('2')

      // Tapping the front card peels it downward and cycles it to the rear slot
      vi.useFakeTimers()
      try {
        await wrapper.find('[data-testid="stats-kpi-card-best"]').trigger('click')
        vi.advanceTimersByTime(220)
        await flushPromises()
        expect(wrapper.find('[data-testid="stats-kpi-card-mean"]').attributes('data-slot')).toBe('0')
        expect(wrapper.find('[data-testid="stats-kpi-card-best"]').attributes('data-slot')).toBe('2')
      } finally {
        vi.useRealTimers()
      }
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: origWidth })
      window.dispatchEvent(new Event('resize'))
      await flushPromises()
    }
    await wrapper.find('[data-testid="timer-tab-timer"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="timer-pad"]').exists()).toBe(true)

    const pad = wrapper.find('[data-testid="timer-pad"]')

    // 1) Press down immediately arms ('ready'), cancel / leaving pad / sliding finger outside pad aborts cleanly back to 'idle'
    const padRectSpy = vi.spyOn(pad.element, 'getBoundingClientRect').mockReturnValue({
      left: 100,
      top: 100,
      right: 400,
      bottom: 350,
      width: 300,
      height: 250,
      x: 100,
      y: 100,
      toJSON: () => ({})
    })
    try {
      await pad.trigger('pointerdown', { button: 0, pointerId: 1, clientX: 200, clientY: 200 })
      expect(pad.attributes('data-state')).toBe('ready')
      expect(wrapper.find('[data-testid="timer-hold-progress"]').exists()).toBe(false)
      await pad.trigger('pointercancel')
      expect(pad.attributes('data-state')).toBe('idle')

      // Desktop mouse leaves card while pressed -> immediately cancels ready state (releasing outside never starts timer)
      await pad.trigger('pointerdown', { button: 0, pointerId: 2, clientX: 200, clientY: 200 })
      expect(pad.attributes('data-state')).toBe('ready')
      await pad.trigger('pointerleave')
      expect(pad.attributes('data-state')).toBe('idle')
      window.dispatchEvent(new Event('pointerup'))
      await flushPromises()
      expect(pad.attributes('data-state')).toBe('idle')

      // Android touch drags finger outside card bounds -> cancels immediately & releasing outside does not start timer
      await pad.trigger('pointerdown', { button: 0, pointerId: 3, pointerType: 'touch', clientX: 220, clientY: 220 })
      expect(pad.attributes('data-state')).toBe('ready')
      await pad.trigger('pointermove', { pointerId: 3, pointerType: 'touch', clientX: 520, clientY: 220 })
      expect(pad.attributes('data-state')).toBe('idle')
      await pad.trigger('pointerup', { button: 0, pointerId: 3, pointerType: 'touch', clientX: 520, clientY: 220 })
      expect(pad.attributes('data-state')).toBe('idle')

      // 2) Press down ('ready') -> release inside pad immediately starts 'running' (no 1.0s wait)
      await pad.trigger('pointerdown', { button: 0, pointerId: 4, clientX: 220, clientY: 220 })
      expect(pad.attributes('data-state')).toBe('ready')
      await pad.trigger('pointerup', { button: 0, pointerId: 4, clientX: 220, clientY: 220 })
      expect(pad.attributes('data-state')).toBe('running')
    } finally {
      padRectSpy.mockRestore()
    }

    // Stop under real timers -> saves solve record & mounts Liquid Glass penalty bar with real timestamps
    await pad.trigger('pointerdown', { button: 0 })
    expect(pad.attributes('data-state')).toBe('idle')
    await flushPromises()
    // Solve history is merged into the Analytics (统计概览) tab, not shown on the Timer stage
    expect(wrapper.find('button[data-testid="timer-history-open-btn"]').exists()).toBe(false)
    expect(document.body.querySelector('[data-testid="timer-history-modal"]')).toBeNull()
    // First solve sets a new PB and triggers inline PB badge + global record celebration banner
    expect(wrapper.find('[data-testid="timer-pb-badge"]').exists()).toBe(true)
    expect(useCelebrationStore().activeCelebration?.source).toBe('timer')

    // Newly saved solve immediately supports +2 and DNF penalty toggles via Liquid Glass bar
    await wrapper.find('button[data-testid="timer-penalty-plus2"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('button[data-testid="timer-penalty-plus2"]').attributes('aria-checked')).toBe('true')
    await wrapper.find('button[data-testid="timer-penalty-dnf"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('button[data-testid="timer-penalty-dnf"]').attributes('aria-checked')).toBe('true')
    expect(wrapper.find('[data-testid="timer-display"]').text()).toBe('DNF')

    // Switch to Analytics (统计概览) tab -> solve history trigger button opens secondary modal with saved record
    await wrapper.find('button[data-testid="timer-tab-stats"]').trigger('click')
    await flushPromises()
    const historyBtn = wrapper.find('button[data-testid="timer-history-open-btn"]')
    expect(historyBtn.exists()).toBe(true)
    await historyBtn.trigger('click')
    await flushPromises()
    const historyModal = document.body.querySelector('[data-testid="timer-history-modal"]')
    expect(historyModal).not.toBeNull()
    const rows = historyModal?.querySelectorAll('[data-testid="timer-solve-row"]') ?? []
    expect(rows.length).toBeGreaterThanOrEqual(1)
    expect(rows[0]?.textContent ?? '').toMatch(/\d{4}-\d{2}-\d{2}/)
    expect(rows[0]?.textContent ?? '').toContain('DNF')
    ;(historyModal?.querySelector('[data-testid="timer-history-close-btn"]') as HTMLButtonElement | null)?.click()
    await flushPromises()
    expect(document.body.querySelector('[data-testid="timer-history-modal"]')).toBeNull()

    // Switch back to Timer stage before key rebinding assertions
    await wrapper.find('button[data-testid="timer-tab-timer"]').trigger('click')
    await flushPromises()

    // 3) Verify custom key rebinding with press-to-ready & release-to-start
    await wrapper.find('button[data-testid="timer-rebind-btn"]').trigger('click')
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyK', key: 'k' }))
    await flushPromises()
    expect(settings.timerTriggerKey).toBe('KeyK')

    // Wait out brief post-stop guard then verify Space is ignored and KeyK press+release starts timer
    await new Promise((r) => setTimeout(r, 250))
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', key: ' ' }))
    await flushPromises()
    expect(wrapper.find('[data-testid="timer-pad"]').attributes('data-state')).toBe('idle')

    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyK', key: 'k' }))
    await flushPromises()
    expect(wrapper.find('[data-testid="timer-pad"]').attributes('data-state')).toBe('ready')

    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyK', key: 'k' }))
    await flushPromises()
    expect(wrapper.find('[data-testid="timer-pad"]').attributes('data-state')).toBe('running')

    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyK', key: 'k' }))
    await flushPromises()
    expect(wrapper.find('[data-testid="timer-pad"]').attributes('data-state')).toBe('idle')

    wrapper.unmount()
  })

  it('AiMascotFloating supports free drag placement (no edge snap), right-click random mood (never hides), wheel/panel scaling, 14-mood expression theater, and strong cursor eye-tracking', async () => {
    localStorage.clear()
    const pinia = createPinia()
    setActivePinia(pinia)
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', component: { template: '<div />' } },
        { path: '/timer', component: { template: '<div />' } },
        { path: '/smart-cube', component: { template: '<div />' } }
      ]
    })
    await router.push('/')
    await router.isReady()

    const mascot = useAiMascotStore()
    const wrapper = mount(AiMascotFloating, { global: { plugins: [pinia, router] } })
    await flushPromises()

    const avatar = wrapper.find('button[data-testid="ai-mascot-avatar"]')
    expect(avatar.exists()).toBe(true)
    expect(avatar.attributes('data-mood')).toBe('idle')
    expect(avatar.attributes('data-sprite')).toBe('idle')
    expect(avatar.attributes('data-scale')).toBe('1.0')
    expect(wrapper.find('[data-testid="mascot-body"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="mascot-body"]').attributes('data-render-mode')).toBe('2d-pure')

    // 1) Cursor tracking shifts portrait subtly & tilts head toward cursor
    window.dispatchEvent(new MouseEvent('pointermove', { clientX: 200, clientY: 180 }))
    await flushPromises()
    expect(avatar.attributes('style')).toContain('rotate(')

    // 2) Right-click performs a random emotional expression, NEVER hides pet, and subsequent Space MUST NOT open pet menu
    await avatar.trigger('pointerdown', { button: 2, clientX: 500, clientY: 500 })
    await avatar.trigger('contextmenu')
    await avatar.trigger('keydown', { code: 'Space', key: ' ' })
    await avatar.trigger('keyup', { code: 'Space', key: ' ' })
    await flushPromises()
    expect(mascot.visible).toBe(true)
    expect(mascot.menuOpen).toBe(false)
    expect(wrapper.find('[data-testid="ai-mascot-root"]').exists()).toBe(true)
    expect(avatar.attributes('data-mood')).not.toBe('idle')

    // 3) Wheel scrolling on avatar scales pet up & down (0.6x–2.0x) and persists
    await avatar.trigger('wheel', { deltaY: -100 })
    await avatar.trigger('wheel', { deltaY: -100 })
    await flushPromises()
    expect(mascot.scale).toBe(1.2)
    expect(avatar.attributes('data-scale')).toBe('1.2')
    expect(wrapper.find('[data-testid="mascot-scale-badge"]').text()).toBe('120%')

    // 4) Single click opens popover with size controls & 8-mood Expression Theater (clean 4x2 grid)
    await avatar.trigger('pointerdown', { button: 0, clientX: 500, clientY: 500 })
    window.dispatchEvent(new MouseEvent('pointerup', { clientX: 500, clientY: 500 }))
    await flushPromises()
    expect(wrapper.find('[data-testid="mascot-popover"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="mascot-mood-grid"]').findAll('button').length).toBe(8)

    // Panel scale buttons (+ / reset / -)
    await wrapper.find('button[data-testid="mascot-scale-up"]').trigger('click')
    expect(mascot.scale).toBe(1.3)
    await wrapper.find('button[data-testid="mascot-scale-reset"]').trigger('click')
    expect(mascot.scale).toBe(1)
    await wrapper.find('button[data-testid="mascot-scale-down"]').trigger('click')
    expect(mascot.scale).toBe(0.9)
    await wrapper.find('button[data-testid="mascot-scale-reset"]').trigger('click')

    // Clicking moods in Expression Theater switches dedicated 2D artwork sprite immediately
    await wrapper.find('button[data-testid="mascot-mood-happy"]').trigger('click')
    expect(avatar.attributes('data-mood')).toBe('happy')
    expect(avatar.attributes('data-sprite')).toBe('happy')
    await wrapper.find('button[data-testid="mascot-mood-cool"]').trigger('click')
    expect(avatar.attributes('data-mood')).toBe('cool')
    expect(avatar.attributes('data-sprite')).toBe('smug')
    await wrapper.find('button[data-testid="mascot-mood-angry"]').trigger('click')
    expect(avatar.attributes('data-mood')).toBe('angry')
    expect(avatar.attributes('data-sprite')).toBe('angry')

    // Sound toggle & 2 bespoke autonomous idle action demos (nap, drawCircles)
    expect(mascot.soundEnabled).toBe(true)
    await wrapper.find('button[data-testid="mascot-sound-toggle"]').trigger('click')
    expect(mascot.soundEnabled).toBe(false)
    await wrapper.find('button[data-testid="mascot-sound-toggle"]').trigger('click')
    expect(mascot.soundEnabled).toBe(true)

    expect(wrapper.find('[data-testid="mascot-idle-actions"]').findAll('button').length).toBe(2)
    await wrapper.find('button[data-testid="mascot-idle-nap"]').trigger('click')
    expect(avatar.attributes('data-idle-action')).toBe('nap')
    expect(avatar.attributes('data-sprite')).toBe('nap-desk')
    await wrapper.find('button[data-testid="mascot-idle-drawCircles"]').trigger('click')
    expect(avatar.attributes('data-idle-action')).toBe('drawCircles')
    expect(avatar.attributes('data-sprite')).toBe('draw-circles')

    // Auto showcase button toggles continuous demo on & off
    await wrapper.find('button[data-testid="mascot-showcase-btn"]').trigger('click')
    expect(mascot.showcaseActive).toBe(true)
    await wrapper.find('button[data-testid="mascot-showcase-btn"]').trigger('click')
    expect(mascot.showcaseActive).toBe(false)

    // 5) Rapid pokes: 3 pokes -> shy, 5 pokes -> angry
    mascot.pokeStreak = 0
    for (let i = 0; i < 3; i++) {
      await avatar.trigger('pointerdown', { button: 0, clientX: 500, clientY: 500 })
      window.dispatchEvent(new MouseEvent('pointerup', { clientX: 500, clientY: 500 }))
    }
    await flushPromises()
    expect(avatar.attributes('data-mood')).toBe('shy')
    for (let i = 0; i < 2; i++) {
      await avatar.trigger('pointerdown', { button: 0, clientX: 500, clientY: 500 })
      window.dispatchEvent(new MouseEvent('pointerup', { clientX: 500, clientY: 500 }))
    }
    await flushPromises()
    expect(avatar.attributes('data-mood')).toBe('angry')

    // 6) Free drag & drop: triggers dizzy while dragging and stays EXACTLY where dropped (no edge snapping!)
    const rootStyleBefore = wrapper.find('[data-testid="ai-mascot-root"]').attributes('style') ?? ''
    const startLeft = Number(/left:\s*(\d+)px/.exec(rootStyleBefore)?.[1] ?? 0)
    const startTop = Number(/top:\s*(\d+)px/.exec(rootStyleBefore)?.[1] ?? 0)

    await avatar.trigger('pointerdown', { button: 0, clientX: 700, clientY: 500 })
    window.dispatchEvent(new MouseEvent('pointermove', { clientX: 460, clientY: 360 }))
    await flushPromises()
    expect(avatar.attributes('data-mood')).toBe('dizzy')
    window.dispatchEvent(new MouseEvent('pointerup', { clientX: 460, clientY: 360 }))
    await flushPromises()

    const expectedDropX = Math.max(14, startLeft - 240)
    const expectedDropY = Math.max(14, startTop - 140)
    expect(mascot.position).toEqual({ x: expectedDropX, y: expectedDropY })
    // Must stay near middle of viewport instead of snapping to left (14) or right edge
    expect(mascot.position!.x).toBeGreaterThan(100)

    // 7) Clicking explicit Hide inside popover still hides CubeBot cleanly
    mascot.menuOpen = true
    await flushPromises()
    await wrapper.find('button[data-testid="mascot-hide-btn"]').trigger('click')
    await flushPromises()
    expect(mascot.visible).toBe(false)
    expect(wrapper.find('[data-testid="ai-mascot-root"]').exists()).toBe(false)

    wrapper.unmount()
  })

  it('RecordCelebrationOverlay renders PB banner & SmartCube triggers PB celebration upon solving scrambled cube', async () => {
    localStorage.clear()
    const pinia = createPinia()
    setActivePinia(pinia)

    const overlayWrapper = mount(RecordCelebrationOverlay, { global: { plugins: [pinia] } })
    const smartStore = useSmartCubeStore()
    const celebration = useCelebrationStore()

    expect(overlayWrapper.find('[data-testid="record-celebration-banner"]').exists()).toBe(false)

    // Scramble cube with 2 moves then solve it live -> triggers Smart Cube PB celebration
    smartStore.connectVirtualCube()
    smartStore.applyScrambleToCube('R U')
    smartStore.applyIncomingMove("U'", 'smart-cube', true)
    smartStore.applyIncomingMove("R'", 'smart-cube', true)
    await flushPromises()

    expect(smartStore.isSolved).toBe(true)
    expect(smartStore.stagePbFlash).toBe(true)
    expect(smartStore.smartCubeBestMs).toBeGreaterThan(0)
    expect(celebration.activeCelebration?.source).toBe('smart-cube')
    expect(overlayWrapper.find('[data-testid="record-celebration-banner"]').exists()).toBe(true)
    expect(overlayWrapper.find('[data-testid="record-confetti-canvas"]').exists()).toBe(false)
    expect(overlayWrapper.find('[data-testid="record-edge-aura-canvas"]').exists()).toBe(false)
    expect(overlayWrapper.find('[data-testid="record-prismatic-shockwave"]').exists()).toBe(true)

    // PB secondary card stays open indefinitely until manually dismissed (never auto-dismisses)
    vi.useFakeTimers()
    try {
      celebration.triggerRecordCelebration({
        source: 'timer',
        kind: 'pb',
        cubeMode: '3x3',
        title: '3x3 Single Record!',
        subtitle: 'New PB',
        timeText: '7.42s'
      })
      await flushPromises()
      vi.advanceTimersByTime(15000)
      await flushPromises()
      expect(celebration.activeCelebration).not.toBeNull()
      expect(overlayWrapper.find('[data-testid="record-celebration-banner"]').exists()).toBe(true)
    } finally {
      vi.useRealTimers()
    }

    // Clicking dismiss closes the banner cleanly
    await overlayWrapper.find('button[data-testid="record-celebration-dismiss"]').trigger('click')
    await flushPromises()
    expect(overlayWrapper.find('[data-testid="record-celebration-banner"]').exists()).toBe(false)

    overlayWrapper.unmount()
  })

  it('BottomColorBar switches WCA bottom/front colors live across SafeSvgViewer & Cube3DPlayer, and FormulaCard derives inverse & L/R mirror', async () => {
    localStorage.clear()
    const pinia = createPinia()
    setActivePinia(pinia)
    const settings = useSettingStore()

    const barWrapper = mount(BottomColorBar, { global: { plugins: [pinia] } })
    const svgWrapper = mount(SafeSvgViewer, {
      props: {
        image: '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="#FACC15"/><rect fill="#F8FAFC"/></svg>',
        imageType: 'svg',
        alt: 'OLL Test'
      },
      global: { plugins: [pinia] }
    })

    // Default canonical: White bottom -> Yellow top (#FACC15 stays #FACC15)
    expect(decodeURIComponent(svgWrapper.find('img').attributes('src') ?? '')).toContain('#FACC15')

    // Click Blue bottom -> Top auto-becomes Green (#22C55E), Bottom becomes Blue (#3B82F6), default Front = White
    await barWrapper.find('button[data-testid="bottom-color-blue"]').trigger('click')
    await flushPromises()
    expect(settings.formulaBottomColor).toBe('blue')
    expect(settings.formulaColorPalette.top).toBe('green')
    expect(settings.formulaColorPalette.front).toBe('white')
    expect(barWrapper.find('[data-testid="bottom-color-summary"]').text()).toContain('蓝底')
    expect(barWrapper.find('[data-testid="bottom-color-summary"]').text()).toContain('绿顶')

    const remappedSrc = decodeURIComponent(svgWrapper.find('img').attributes('src') ?? '')
    expect(remappedSrc).toContain('#22C55E')
    expect(remappedSrc).toContain('#3B82F6')

    // Compact mode opens as a secondary modal (Teleport to body)
    const compactBar = mount(BottomColorBar, { props: { compact: true }, global: { plugins: [pinia] } })
    expect(document.body.querySelector('[data-testid="bottom-color-modal"]')).toBeNull()
    await compactBar.find('button[data-testid="bottom-color-open-btn"]').trigger('click')
    await flushPromises()
    const colorModal = document.body.querySelector('[data-testid="bottom-color-modal"]')
    expect(colorModal).not.toBeNull()
    colorModal?.querySelector<HTMLButtonElement>('[data-testid="bottom-color-yellow"]')?.click()
    await flushPromises()
    expect(settings.formulaBottomColor).toBe('yellow')
    expect(compactBar.find('[data-testid="bottom-color-summary"]').text()).toContain('黄底')
    colorModal?.querySelector<HTMLButtonElement>('[data-testid="bottom-color-close-btn"]')?.click()
    await flushPromises()
    expect(document.body.querySelector('[data-testid="bottom-color-modal"]')).toBeNull()
    // Restore blue for the Cube3DPlayer legend assertion right below
    settings.setFormulaBottomColor('blue')
    compactBar.unmount()

    // Cube3DPlayer defaults to Stage Mask ON & allows toggling between Stage Mask and Full Colors
    const cubeWrapper = mount(Cube3DPlayer, {
      props: {
        formula: "R U R' U'",
        mode: '3x3',
        moduleName: 'OLL',
        stageMask: 'oll'
      },
      global: { plugins: [pinia] }
    })
    expect(settings.formulaFocusMask).toBe(true)
    expect(cubeWrapper.find('[data-testid="cube3d-orientation-legend"]').text()).toContain('底面 D 蓝')
    expect(cubeWrapper.find('[data-testid="cube3d-orientation-legend"]').text()).toContain('顶面 U 绿')
    expect(cubeWrapper.find('[data-testid="cube3d-stage-scope-pill"]').text()).toContain('前两层+顶色')
    await cubeWrapper.find('button[data-testid="cube3d-focus-toggle"]').trigger('click')
    expect(settings.formulaFocusMask).toBe(false)
    await cubeWrapper.find('button[data-testid="cube3d-focus-toggle"]').trigger('click')
    expect(settings.formulaFocusMask).toBe(true)

    // FormulaCard derives exact Inverse/Setup & L/R Mirror and emits preview/save events
    const cardWrapper = mount(FormulaCard, {
      props: {
        formula: {
          id: 101,
          stateId: 1,
          content: "R U R' U'",
          formatted: "R U R' U'",
          hand: 'middle',
          remark: '底面白色角块在顶层',
          mastered: false,
          isScramble: false,
          sort: 1,
          cubeMode: '3x3',
          createTime: new Date().toISOString()
        },
        mode: '3x3'
      },
      global: { plugins: [pinia] }
    })
    // Remark color word dynamically updated from 白 -> 蓝!
    expect(cardWrapper.text()).toContain('底面蓝色角块在顶层')

    await cardWrapper.find('button[data-testid="formula-invert-btn"]').trigger('click')
    expect(cardWrapper.find('[data-testid="formula-derived-text"]').text()).toBe("U R U' R'")

    await cardWrapper.find('button[data-testid="formula-mirror-btn"]').trigger('click')
    expect(cardWrapper.find('[data-testid="formula-derived-text"]').text()).toBe("L' U' L U")

    await cardWrapper.find('button[data-testid="formula-derived-preview-3d"]').trigger('click')
    expect(cardWrapper.emitted('preview-derived-3d')?.[0]?.[0]).toEqual({
      kind: 'mirror',
      formula: "L' U' L U",
      isScramble: false
    })

    // Reset back to White bottom cleanly
    await barWrapper.find('button[data-testid="bottom-color-reset-btn"]').trigger('click')
    expect(settings.formulaColorPalette.isCanonical).toBe(true)
    // Enlarged tactile pill buttons display readable color labels directly on bottom & front controls
    expect(barWrapper.find('button[data-testid="bottom-color-white"]').text()).toContain('白')
    expect(barWrapper.find('button[data-testid="front-color-green"]').text()).toContain('绿')

    // StateWorkspace renders enlarged cards with inline primary formula strips & 3-tier scale switcher
    const library = useLibraryStore()
    library.modules = [
      { id: 1, name: 'F2L', desc: 'F2L', type: 'builtIn', sort: 1, cubeMode: '3x3', color: '#2563EB', createTime: '' }
    ]
    library.sets = [
      { id: 10, moduleId: 1, name: '全部状态', desc: '', type: 'builtIn', sort: 1, cubeMode: '3x3', createTime: '' }
    ]
    library.states = [
      {
        id: 100,
        code: 'F2L-01',
        name: 'F2L 01 标态右入',
        desc: '角棱分离异色，顶层直接三步入右前槽',
        image: '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="#FACC15"/></svg>',
        imageType: 'svg',
        cubeMode: '3x3',
        createTime: ''
      }
    ]
    library.relations = [{ id: 1, stateId: 100, setId: 10, sort: 1, cubeMode: '3x3' }]
    library.formulas = [
      {
        id: 1000,
        stateId: 100,
        content: "U R U' R'",
        formatted: "U R U' R'",
        hand: 'middle',
        remark: '',
        mastered: false,
        isScramble: false,
        sort: 1,
        cubeMode: '3x3',
        createTime: ''
      }
    ]
    library.selectedModuleId = 1
    library.selectedSetId = 10
    library.selectedStateId = 100

    const wsWrapper = mount(StateWorkspace, { global: { plugins: [pinia] } })
    expect(settings.caseCardScale).toBe('comfortable')
    expect(wsWrapper.find('[data-testid="state-card-formula"]').text()).toBe("U R U' R'")
    expect(wsWrapper.find('[data-testid="state-card-legend"]').classes()).toContain('h-[84px]')

    await wsWrapper.find('button[data-testid="card-scale-large"]').trigger('click')
    expect(settings.caseCardScale).toBe('large')
    expect(wsWrapper.find('[data-testid="state-card-legend"]').classes()).toContain('h-[104px]')

    await wsWrapper.find('button[data-testid="card-scale-compact"]').trigger('click')
    expect(settings.caseCardScale).toBe('compact')
    expect(wsWrapper.find('[data-testid="state-card-legend"]').classes()).toContain('h-16')

    // Cross-on-Top mode in Cube3DPlayer flips active Bottom color onto TOP for LBL Step 1 novices
    // and displays the exact stage goal completion badge (not "cube solved") on the final step
    const crossCubeWrapper = mount(Cube3DPlayer, {
      props: {
        formula: "F U' R U",
        mode: '3x3',
        moduleName: '层先法',
        stageMask: 'cross-top',
        crossOnTop: true
      },
      global: { plugins: [pinia] }
    })
    expect(crossCubeWrapper.find('[data-testid="cube3d-cross-guide-banner"]').text()).toContain('底色朝上')
    expect(crossCubeWrapper.find('[data-testid="cube3d-orientation-legend"]').text()).toContain('顶面 U 白')
    expect(crossCubeWrapper.find('[data-testid="cube3d-stage-scope-pill"]').text()).toContain('仅显示底面十字')
    // Jump to final step (step 4 of 4) -> displays exact Step Goal badge instead of implying full solve
    const chips = crossCubeWrapper.findAll('[data-testid="cube3d-step-chip"]')
    await chips[chips.length - 1].trigger('click')
    await flushPromises()
    expect(crossCubeWrapper.find('[data-testid="cube3d-stage-goal-badge"]').text()).toContain('底面十字已达成')

    settings.setFormulaBottomColor('blue')
    await flushPromises()
    expect(crossCubeWrapper.find('[data-testid="cube3d-orientation-legend"]').text()).toContain('顶面 U 蓝')
    settings.resetFormulaColorScheme()
    crossCubeWrapper.unmount()

    wsWrapper.unmount()
    cardWrapper.unmount()
    cubeWrapper.unmount()
    svgWrapper.unmount()
    barWrapper.unmount()
  })

  it('Android/mobile viewport renders MobileTabBar, single-pane Workspace detail back button, and Android uninstall guide in AboutView', async () => {
    const prevWidth = window.innerWidth
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 412 })
    window.dispatchEvent(new Event('resize'))

    try {
      const pinia = createPinia()
      setActivePinia(pinia)
      const mobileRouter = createRouter({
        history: createMemoryHistory(),
        routes: [
          { path: '/', component: { template: '<div />' } },
          { path: '/timer', component: { template: '<div />' } },
          { path: '/smart-cube', component: { template: '<div />' } },
          { path: '/settings', component: { template: '<div />' } },
          { path: '/about', component: { template: '<div />' } }
        ]
      })
      await mobileRouter.push('/')
      await mobileRouter.isReady()

      const appWrapper = mount(App, {
        global: { plugins: [pinia, mobileRouter], stubs: { teleport: true } }
      })
      await flushPromises()
      expect(appWrapper.find('[data-testid="mobile-tab-bar"]').exists()).toBe(true)
      expect(appWrapper.find('[data-testid="sidebar-drawer-slot"]').exists()).toBe(false)
      appWrapper.unmount()

      const libStore = useLibraryStore()
      const nowIso = '2026-01-01T00:00:00.000Z'
      libStore.modules = [
        { id: 1, cubeMode: '3x3', name: '新手层先法', desc: '', color: '#10B981', sort: 0, type: 'builtIn', createTime: nowIso },
        { id: 2, cubeMode: '3x3', name: 'F2L', desc: '', color: '#2563EB', folder: 'CFOP', sort: 1, type: 'builtIn', createTime: nowIso },
        { id: 3, cubeMode: '3x3', name: 'OLL', desc: '', color: '#4F46E5', folder: 'CFOP', sort: 2, type: 'builtIn', createTime: nowIso },
        { id: 4, cubeMode: '3x3', name: 'PLL', desc: '', color: '#9333EA', folder: 'CFOP', sort: 3, type: 'builtIn', createTime: nowIso },
        { id: 5, cubeMode: '3x3', name: 'Roux', desc: '', color: '#F59E0B', sort: 4, type: 'builtIn', createTime: nowIso }
      ]
      libStore.sets = [
        { id: 11, moduleId: 1, cubeMode: '3x3', name: '全部状态', desc: '', type: 'builtIn', sort: 0, createTime: nowIso },
        { id: 21, moduleId: 2, cubeMode: '3x3', name: '全部状态', desc: '', type: 'builtIn', sort: 0, createTime: nowIso },
        { id: 31, moduleId: 3, cubeMode: '3x3', name: '全部状态', desc: '', type: 'builtIn', sort: 0, createTime: nowIso },
        { id: 41, moduleId: 4, cubeMode: '3x3', name: '全部状态', desc: '', type: 'builtIn', sort: 0, createTime: nowIso },
        { id: 51, moduleId: 5, cubeMode: '3x3', name: '全部状态', desc: '', type: 'builtIn', sort: 0, createTime: nowIso }
      ]
      libStore.selectedModuleId = 1
      libStore.selectedSetId = 11
      const wsMobileWrapper = mount(StateWorkspace, {
        global: { plugins: [pinia, mobileRouter], stubs: { teleport: true } }
      })
      await flushPromises()
      expect(wsMobileWrapper.find('[data-testid="mobile-library-header"]').exists()).toBe(true)
      // Single-row compact header collapses cube mode, algorithm systems, and case groups behind ONE morphing menu pill
      expect(wsMobileWrapper.find('[data-testid="mobile-library-menu-btn"]').exists()).toBe(true)
      expect(wsMobileWrapper.find('[data-testid="mobile-library-menu-modal"]').exists()).toBe(false)

      // Open unified menu popup -> contains cube modes, merged CFOP system, CFOP F2L/OLL/PLL stages, and case groups
      await wsMobileWrapper.find('[data-testid="mobile-library-menu-btn"]').trigger('click')
      await flushPromises()
      expect(wsMobileWrapper.find('[data-testid="mobile-library-menu-modal"]').exists()).toBe(true)
      expect(wsMobileWrapper.find('[data-testid="mobile-cube-mode-3x3"]').exists()).toBe(true)
      const methodsStripText = wsMobileWrapper.find('[data-testid="mobile-methods-strip"]').text()
      expect(methodsStripText).toContain('CFOP')
      expect(methodsStripText).not.toContain('F2L')
      expect(methodsStripText).not.toContain('OLL')
      expect(methodsStripText).not.toContain('PLL')
      await wsMobileWrapper.find('[data-testid="mobile-method-cfop"]').trigger('click')
      await flushPromises()
      expect(wsMobileWrapper.find('[data-testid="mobile-cfop-stage-strip"]').exists()).toBe(true)
      expect(wsMobileWrapper.find('[data-testid="mobile-cfop-stage-f2l"]').exists()).toBe(true)
      expect(wsMobileWrapper.find('[data-testid="mobile-cfop-stage-oll"]').exists()).toBe(true)
      expect(wsMobileWrapper.find('[data-testid="mobile-cfop-stage-pll"]').exists()).toBe(true)
      await wsMobileWrapper.find('[data-testid="mobile-cfop-stage-pll"]').trigger('click')
      await flushPromises()
      expect(wsMobileWrapper.find('[data-testid="mobile-cfop-stage-pll"]').attributes('aria-checked')).toBe('true')
      expect(wsMobileWrapper.find('[data-testid="mobile-sets-strip"]').exists()).toBe(true)
      await wsMobileWrapper.find('[data-testid="mobile-library-menu-close"]').trigger('click')
      await flushPromises()
      expect(wsMobileWrapper.find('[data-testid="mobile-library-menu-modal"]').exists()).toBe(false)
      expect(wsMobileWrapper.find('[data-testid="mobile-library-menu-btn"]').text()).toContain('3×3 · CFOP · PLL')
      wsMobileWrapper.unmount()

      const touchCubeWrapper = mount(Cube3DPlayer, {
        props: { formula: "R U R' U'", mode: '3x3', mobileNative: true },
        global: { plugins: [pinia] }
      })
      expect(touchCubeWrapper.find('[data-testid="cube3d-canvas"]').classes()).toContain('touch-none')
      touchCubeWrapper.unmount()

      // Secondary modal popup & edge-particle dissolve close flow on mobile/Android
      const uiStore = useUiStore()
      const workspaceViewWrapper = mount(WorkspaceView, {
        global: { plugins: [pinia, mobileRouter], stubs: { teleport: true } }
      })
      await flushPromises()
      expect(workspaceViewWrapper.find('[data-testid="mobile-detail-modal"]').exists()).toBe(false)
      uiStore.openMobileDetail({ left: 20, top: 120, width: 160, height: 140 })
      await flushPromises()
      expect(workspaceViewWrapper.find('[data-testid="mobile-detail-modal"]').exists()).toBe(true)
      expect(workspaceViewWrapper.find('[data-testid="modal-water-glass-canvas"]').exists()).toBe(true)
      uiStore.requestCloseMobileDetail()
      await flushPromises()
      expect(uiStore.mobileDetailOpen).toBe(false)
      workspaceViewWrapper.unmount()

      const prevApi = window.cubebaseAPI
      window.cubebaseAPI = {
        ...(prevApi as NonNullable<typeof window.cubebaseAPI>),
        getAppInfo: async () => ({
          appName: '素魔 (SuMo)',
          version: '1.11.0',
          platform: 'android',
          isElectron: false
        })
      }
      const aboutAndroidWrapper = mount(AboutView, {
        global: { plugins: [pinia] }
      })
      await flushPromises()
      expect(aboutAndroidWrapper.find('[data-testid="uninstall-guide"]').exists()).toBe(false)
      expect(aboutAndroidWrapper.find('[data-testid="about-attribution"]').text()).toContain('MIT License')
      aboutAndroidWrapper.unmount()
      window.cubebaseAPI = prevApi
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: prevWidth })
      window.dispatchEvent(new Event('resize'))
    }
  })

  it('StateDetailPane keeps 3D cube demo hidden by default until user manually clicks Show 3D and collapses on state switch', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const library = useLibraryStore()
    const nowIso = new Date().toISOString()
    library.activeMode = '3x3'
    library.modules = [
      { id: 1, cubeMode: '3x3', name: 'OLL', desc: '', color: '#3B82F6', type: 'builtIn', sort: 0, createTime: nowIso }
    ]
    library.sets = [
      { id: 11, moduleId: 1, cubeMode: '3x3', name: '全部状态', desc: '', type: 'builtIn', sort: 0, createTime: nowIso }
    ]
    library.states = [
      { id: 101, cubeMode: '3x3', code: 'OLL-27', name: '小鱼 Sune', desc: '', image: '', imageType: '', createTime: nowIso },
      { id: 102, cubeMode: '3x3', code: 'OLL-26', name: '反小鱼 Anti-Sune', desc: '', image: '', imageType: '', createTime: nowIso }
    ]
    library.formulas = [
      { id: 201, stateId: 101, cubeMode: '3x3', content: "R U R' U R U2 R'", formatted: "R U R' U R U2 R'", hand: 'middle', remark: '', isScramble: false, mastered: false, sort: 0, createTime: nowIso },
      { id: 202, stateId: 102, cubeMode: '3x3', content: "R U2 R' U' R U' R'", formatted: "R U2 R' U' R U' R'", hand: 'middle', remark: '', isScramble: false, mastered: false, sort: 0, createTime: nowIso }
    ]
    library.selectedModuleId = 1
    library.selectedSetId = 11
    library.selectedStateId = 101

    const { default: StateDetailPane } = await import('@/components/layout/StateDetailPane.vue')
    const wrapper = mount(StateDetailPane, {
      props: { mobileFullWidth: true },
      global: { plugins: [pinia] }
    })
    await flushPromises()

    // Hidden by default on open
    expect(wrapper.findComponent(Cube3DPlayer).exists()).toBe(false)
    const toggleBtn = wrapper.find('[data-testid="toggle-3d-player-btn"]')
    expect(toggleBtn.exists()).toBe(true)
    expect(toggleBtn.text()).toContain('显示 3D')

    // Manually clicking opens the 3D cube player
    await toggleBtn.trigger('click')
    await flushPromises()
    expect(wrapper.findComponent(Cube3DPlayer).exists()).toBe(true)
    expect(toggleBtn.text()).toContain('隐藏 3D')

    // Switching to another state resets 3D cube player back to collapsed
    library.selectedStateId = 102
    await flushPromises()
    expect(wrapper.findComponent(Cube3DPlayer).exists()).toBe(false)

    wrapper.unmount()
  })

  it('SmartCubeView renders uncluttered mobile hero dock and progressive-disclosure debug accordion on narrow phone viewports', async () => {
    const prevWidth = window.innerWidth
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 390 })
    window.dispatchEvent(new Event('resize'))
    try {
      const pinia = createPinia()
      setActivePinia(pinia)
      const router = createRouter({
        history: createMemoryHistory(),
        routes: [{ path: '/smart-cube', component: SmartCubeView }]
      })
      await router.push('/smart-cube')
      await router.isReady()

      const wrapper = mount(SmartCubeView, {
        global: { plugins: [pinia, router], stubs: { teleport: true } }
      })
      await flushPromises()

      expect(wrapper.find('[data-testid="smartcube-mobile-header"]').exists()).toBe(true)
      expect(wrapper.find('[data-testid="smartcube-mobile-dock"]').exists()).toBe(true)
      expect(wrapper.find('[data-testid="connect-ble-cube-btn"]').exists()).toBe(true)
      expect(wrapper.find('[data-testid="smartcube-3d-canvas"]').exists()).toBe(true)
      expect(wrapper.find('[data-testid="mobile-smartcube-debug-accordion"]').exists()).toBe(true)

      // 2D net & manual keypad stay collapsed by default to keep mobile layout breathable
      const debugToggle = wrapper.find('[data-testid="mobile-smartcube-debug-toggle"]')
      expect(debugToggle.attributes('aria-expanded')).toBe('false')
      expect(wrapper.find('[data-testid="mobile-smartcube-debug-accordion"]').text()).not.toContain('支持蓝牙协议')

      // Tapping disclosure expands 2D net, manual keypad, and protocol chips cleanly
      await debugToggle.trigger('click')
      await flushPromises()
      expect(debugToggle.attributes('aria-expanded')).toBe('true')
      expect(wrapper.find('[data-testid="mobile-smartcube-debug-accordion"]').text()).toContain('支持蓝牙协议')

      wrapper.unmount()

      // SettingsView narrow-phone layout renders frameless mobile header + Inset Grouped backup action list
      const settingsWrapper = mount(SettingsView, {
        global: { plugins: [pinia], stubs: { teleport: true } }
      })
      await flushPromises()
      expect(settingsWrapper.find('[data-testid="settings-mobile-header"]').exists()).toBe(true)
      expect(settingsWrapper.find('[data-testid="settings-mobile-data-list"]').exists()).toBe(true)
      expect(settingsWrapper.find('[data-testid="settings-pane-nav"]').exists()).toBe(true)
      expect(settingsWrapper.find('[data-testid="settings-reset-library-btn"]').exists()).toBe(true)
      settingsWrapper.unmount()
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: prevWidth })
      window.dispatchEvent(new Event('resize'))
    }
  })
})
