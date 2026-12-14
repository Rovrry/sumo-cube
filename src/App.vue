<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterView, useRouter } from 'vue-router'
import { PanelLeftOpen } from 'lucide-vue-next'
import DesktopSidebar from '@/components/layout/DesktopSidebar.vue'
import AiMascotFloating from '@/components/ai/AiMascotFloating.vue'
import RecordCelebrationOverlay from '@/components/common/RecordCelebrationOverlay.vue'
import SearchModal from '@/components/common/SearchModal.vue'
import ConfirmDialog from '@/components/common/ConfirmDialog.vue'
import ToastContainer from '@/components/common/ToastContainer.vue'
import { useI18n } from '@/i18n'
import { useCubeModeStore } from '@/stores/cubeModeStore'
import { useLibraryStore } from '@/stores/libraryStore'
import { useSettingStore } from '@/stores/settingStore'
import { useUiStore } from '@/stores/uiStore'

const router = useRouter()
const { isEn } = useI18n()
const modeStore = useCubeModeStore()
const library = useLibraryStore()
const settings = useSettingStore()
const ui = useUiStore()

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
  } else if (e.key === 'Escape' && ui.searchOpen) {
    ui.searchOpen = false
  }
}

onMounted(async () => {
  settings.applyThemeToDocument()
  await settings.loadLetterImages()
  await library.loadMode(modeStore.currentMode)
  window.addEventListener('keydown', handleGlobalKeydown)
})

onBeforeUnmount(() => {
  clearSidebarTimers()
  window.removeEventListener('keydown', handleGlobalKeydown)
})
</script>

<template>
  <div
    class="cb-app-shell flex h-screen w-screen overflow-hidden"
    :data-sidebar-collapsed="shellCollapsed ? 'true' : 'false'"
  >
    <div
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
    <main class="relative flex h-full min-w-0 flex-1 overflow-hidden">
      <Transition name="cb-expand-fade">
        <button
          v-if="shellCollapsed"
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
          <component :is="Component" />
        </Transition>
      </RouterView>
    </main>
    <SearchModal />
    <ConfirmDialog />
    <ToastContainer />
    <RecordCelebrationOverlay />
    <AiMascotFloating />
  </div>
</template>
