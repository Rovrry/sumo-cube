<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterView, useRouter } from 'vue-router'
import { App as CapApp } from '@capacitor/app'
import { PanelLeftOpen } from 'lucide-vue-next'
import DesktopSidebar from '@/components/layout/DesktopSidebar.vue'
import MobileTabBar from '@/components/layout/MobileTabBar.vue'
import AiAssistantModal from '@/components/ai/AiAssistantModal.vue'
import AiMascotFloating from '@/components/ai/AiMascotFloating.vue'
import AboutModal from '@/components/common/AboutModal.vue'
import RecordCelebrationOverlay from '@/components/common/RecordCelebrationOverlay.vue'
import LaunchSplashOverlay from '@/components/common/LaunchSplashOverlay.vue'
import SearchModal from '@/components/common/SearchModal.vue'
import ConfirmDialog from '@/components/common/ConfirmDialog.vue'
import ToastContainer from '@/components/common/ToastContainer.vue'
import { useI18n } from '@/i18n'
import { useAiAssistantStore } from '@/stores/aiAssistantStore'
import { useCubeModeStore } from '@/stores/cubeModeStore'
import { useLibraryStore } from '@/stores/libraryStore'
import { useSettingStore } from '@/stores/settingStore'
import { useUiStore } from '@/stores/uiStore'
import { isCapacitorNative, useViewportLayout } from '@/utils/mobileEnv'
import { installModalMorphTracker } from '@/utils/modalMorph'
import { cancelActiveThemeSweep } from '@/utils/themeTransition'

const router = useRouter()
const { isEn } = useI18n()
const aiAssistant = useAiAssistantStore()
const modeStore = useCubeModeStore()
const library = useLibraryStore()
const settings = useSettingStore()
const ui = useUiStore()
const { isCompactNav } = useViewportLayout()

let lastAndroidBackTs = 0
let removeAndroidBackListener: (() => Promise<void>) | null = null
let removeAndroidStateListener: (() => Promise<void>) | null = null
let removeModalMorphTracker: (() => void) | null = null

function recoverUiAfterWake() {
  cancelActiveThemeSweep()
  if (typeof document !== 'undefined' && document.body) {
    document.body.style.pointerEvents = ''
    document.body.style.cursor = ''
    document.body.style.userSelect = ''
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('sumo:app-resume'))
  }
}

function handleVisibilityChange() {
  if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
    recoverUiAfterWake()
  }
}

function handlePageShow() {
  recoverUiAfterWake()
}

type SidebarDrawerStage = 'open' | 'unfolding' | 'folding' | 'folded'

const shellCollapsed = ref(settings.sidebarCollapsed)
const drawerStage = ref<SidebarDrawerStage>(settings.sidebarCollapsed ? 'folded' : 'open')
let phaseTimer: number | null = null
let settleTimer: number | null = null

function clearSidebarTimers() {
  if (phaseTimer !== null) {
    window.clearTimeout(phaseTimer)
    phaseTimer = null
  }
  if (settleTimer !== null) {
    window.clearTimeout(settleTimer)
    settleTimer = null
  }
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false
}

watch(
  () => settings.sidebarCollapsed,
  (collapsed) => {
    clearSidebarTimers()

    if (prefersReducedMotion()) {
      shellCollapsed.value = collapsed
      drawerStage.value = collapsed ? 'folded' : 'open'
      return
    }

    if (collapsed) {
      // If drawers are already folded (interrupted early during expand), slide shell shut right away
      if (drawerStage.value === 'folded') {
        shellCollapsed.value = true
        return
      }
      // Phase 1: Fold lower drawers from bottom to top while sidebar frame stays anchored
      drawerStage.value = 'folding'
      phaseTimer = window.setTimeout(() => {
        phaseTimer = null
        // Phase 2: Glide sidebar frame smoothly inward to the left
        shellCollapsed.value = true
        drawerStage.value = 'folded'
      }, 290)
    } else {
      // If shell was still open (interrupted during bottom-up fold), immediately cascade drawers back down
      if (!shellCollapsed.value) {
        drawerStage.value = 'unfolding'
        settleTimer = window.setTimeout(() => {
          settleTimer = null
          drawerStage.value = 'open'
        }, 520)
        return
      }
      // Phase 1: Glide sidebar frame smoothly out from left while lower drawers stay tucked
      drawerStage.value = 'folded'
      shellCollapsed.value = false
      phaseTimer = window.setTimeout(() => {
        phaseTimer = null
        // Phase 2: Cascade Algorithm Systems -> State Groups downward layer by layer
        drawerStage.value = 'unfolding'
        settleTimer = window.setTimeout(() => {
          settleTimer = null
          drawerStage.value = 'open'
        }, 520)
      }, 170)
    }
  }
)

function handleGlobalKeydown(e: KeyboardEvent) {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault()
    ui.searchOpen = !ui.searchOpen
  } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'j') {
    e.preventDefault()
    aiAssistant.modalOpen = !aiAssistant.modalOpen
  } else if ((e.ctrlKey || e.metaKey) && e.key === ',') {
    e.preventDefault()
    void router.push('/settings')
  } else if ((e.ctrlKey || e.metaKey) && e.key === '\\') {
    e.preventDefault()
    settings.toggleSidebarCollapsed()
  } else if ((e.ctrlKey || e.metaKey) && e.key === '1') {
    e.preventDefault()
    void router.push('/')
  } else if ((e.ctrlKey || e.metaKey) && e.key === '2') {
    e.preventDefault()
    void router.push('/timer')
  } else if ((e.ctrlKey || e.metaKey) && e.key === '3') {
    e.preventDefault()
    void router.push('/smart-cube')
  } else if (e.key === 'Escape' && aiAssistant.modalOpen) {
    aiAssistant.closeModal()
  } else if (e.key === 'Escape' && ui.aboutOpen) {
    ui.closeAbout()
  } else if (e.key === 'Escape' && ui.mobileLibraryPicker) {
    ui.closeMobileLibraryPicker()
  } else if (e.key === 'Escape' && ui.bottomColorOpen) {
    ui.closeBottomColor()
  } else if (e.key === 'Escape' && ui.datePickerOpen) {
    ui.closeDatePicker()
  } else if (e.key === 'Escape' && ui.timerHistoryOpen) {
    ui.closeTimerHistory()
  } else if (e.key === 'Escape' && ui.smartCubeGuideOpen) {
    ui.closeSmartCubeGuide()
  } else if (e.key === 'Escape' && ui.searchOpen) {
    ui.searchOpen = false
  } else if (e.key === 'Escape' && ui.mobileDetailOpen) {
    e.preventDefault()
    ui.requestCloseMobileDetail()
  }
}

onMounted(async () => {
  settings.applyThemeToDocument()
  await settings.loadLetterImages()
  await library.loadMode(modeStore.currentMode)
  removeModalMorphTracker = installModalMorphTracker()
  window.addEventListener('keydown', handleGlobalKeydown)
  document.addEventListener('visibilitychange', handleVisibilityChange)
  window.addEventListener('pageshow', handlePageShow)

  if (isCapacitorNative()) {
    try {
      const handle = await CapApp.addListener('backButton', () => {
        if (ui.confirmState.visible) {
          ui.resolveConfirm(false)
          return
        }
        if (aiAssistant.modalOpen) {
          aiAssistant.closeModal()
          return
        }
        if (ui.aboutOpen) {
          ui.closeAbout()
          return
        }
        if (ui.mobileLibraryPicker) {
          ui.closeMobileLibraryPicker()
          return
        }
        if (ui.bottomColorOpen) {
          ui.closeBottomColor()
          return
        }
        if (ui.datePickerOpen) {
          ui.closeDatePicker()
          return
        }
        if (ui.timerHistoryOpen) {
          ui.closeTimerHistory()
          return
        }
        if (ui.smartCubeGuideOpen) {
          ui.closeSmartCubeGuide()
          return
        }
        if (ui.searchOpen) {
          ui.searchOpen = false
          return
        }
        if (ui.mobileDrawerOpen) {
          ui.closeMobileDrawer()
          return
        }
        if (router.currentRoute.value.path === '/' && ui.mobileDetailOpen) {
          ui.requestCloseMobileDetail()
          return
        }
        if (router.currentRoute.value.path !== '/') {
          void router.push('/')
          return
        }
        const now = Date.now()
        if (now - lastAndroidBackTs < 2000) {
          void CapApp.exitApp()
        } else {
          lastAndroidBackTs = now
          ui.notify(isEn.value ? 'Press back again to exit SuMo' : '再按一次返回键退出素魔', 'info', 2000)
        }
      })
      removeAndroidBackListener = () => handle.remove()

      const stateHandle = await CapApp.addListener('appStateChange', ({ isActive }) => {
        if (isActive) {
          recoverUiAfterWake()
        }
      })
      removeAndroidStateListener = () => stateHandle.remove()
    } catch {
      // Ignore if running outside native Capacitor bridge
    }
  }
})

onBeforeUnmount(() => {
  clearSidebarTimers()
  removeModalMorphTracker?.()
  removeModalMorphTracker = null
  window.removeEventListener('keydown', handleGlobalKeydown)
  document.removeEventListener('visibilitychange', handleVisibilityChange)
  window.removeEventListener('pageshow', handlePageShow)
  if (removeAndroidBackListener) {
    void removeAndroidBackListener()
    removeAndroidBackListener = null
  }
  if (removeAndroidStateListener) {
    void removeAndroidStateListener()
    removeAndroidStateListener = null
  }
})
</script>

<template>
  <div
    class="cb-app-shell flex h-[100dvh] w-screen overflow-hidden"
    :class="isCompactNav ? 'flex-col' : 'flex-row'"
    :data-sidebar-collapsed="shellCollapsed ? 'true' : 'false'"
    :data-mobile-layout="isCompactNav ? 'true' : 'false'"
  >
    <div
      v-if="!isCompactNav"
      data-testid="sidebar-drawer-slot"
      class="cb-sidebar-drawer-slot relative h-full shrink-0"
      :class="shellCollapsed ? 'is-collapsed' : 'is-expanded'"
      :data-sidebar-collapsed="shellCollapsed ? 'true' : 'false'"
      :data-drawer-stage="drawerStage"
    >
      <div
        class="cb-sidebar-drawer-body h-full w-[252px]"
        :aria-hidden="shellCollapsed ? 'true' : undefined"
        :inert="shellCollapsed || undefined"
      >
        <DesktopSidebar :drawer-stage="drawerStage" />
      </div>
    </div>

    <!-- Mobile / Portrait Tablet Slide-Over Drawer -->
    <Transition name="cb-drawer">
      <div
        v-if="isCompactNav && ui.mobileDrawerOpen"
        data-testid="mobile-sidebar-backdrop"
        class="fixed inset-0 z-40 flex bg-black/50"
        @click.self="ui.closeMobileDrawer()"
      >
        <div class="h-full w-[280px] max-w-[84vw] shadow-2xl">
          <DesktopSidebar drawer-stage="open" :mobile-drawer="true" />
        </div>
      </div>
    </Transition>

    <main class="relative flex min-h-0 min-w-0 flex-1 overflow-hidden">
      <Transition name="cb-expand-fade">
        <button
          v-if="!isCompactNav && shellCollapsed"
          type="button"
          data-testid="sidebar-expand-btn"
          :aria-label="isEn ? 'Show Sidebar (Ctrl+\\)' : '展开侧边栏 (Ctrl+\\)'"
          :title="isEn ? 'Show Sidebar (Ctrl+\\)' : '展开侧边栏 (Ctrl+\\)'"
          class="cb-surface cb-expand-fab fixed left-3 top-3 z-30 flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
          @click="settings.toggleSidebarCollapsed(false)"
        >
          <PanelLeftOpen class="h-4 w-4" />
        </button>
      </Transition>
      <RouterView v-slot="{ Component }">
        <Transition name="cb-page" mode="out-in">
          <KeepAlive :include="['WorkspaceView']">
            <component :is="Component" />
          </KeepAlive>
        </Transition>
      </RouterView>
    </main>

    <MobileTabBar v-if="isCompactNav" />
    <AboutModal v-model="ui.aboutOpen" />
    <AiAssistantModal />
    <SearchModal />
    <ConfirmDialog />
    <ToastContainer />
    <RecordCelebrationOverlay />
    <LaunchSplashOverlay />
    <AiMascotFloating />
  </div>
</template>
