<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { RouterView, useRouter } from 'vue-router'
import { PanelLeftOpen } from 'lucide-vue-next'
import DesktopSidebar from '@/components/layout/DesktopSidebar.vue'
import AiMascotFloating from '@/components/ai/AiMascotFloating.vue'
import RecordCelebrationOverlay from '@/components/common/RecordCelebrationOverlay.vue'
import SciFiIntroOverlay from '@/components/common/SciFiIntroOverlay.vue'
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
const introActive = ref<boolean>(settings.startupIntroEnabled)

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
  window.removeEventListener('keydown', handleGlobalKeydown)
})
</script>

<template>
  <div class="cb-app-shell relative h-screen w-screen overflow-hidden">
    <div
      class="flex h-full w-full overflow-hidden transition-transform duration-500 ease-out"
      :style="introActive ? { transform: 'scale(0.982)' } : undefined"
    >
      <DesktopSidebar v-show="!settings.sidebarCollapsed" />
      <main class="relative flex h-full min-w-0 flex-1 overflow-hidden">
        <button
          v-if="settings.sidebarCollapsed"
          type="button"
          data-testid="sidebar-expand-btn"
          :aria-label="isEn ? 'Show Sidebar (Ctrl+\\)' : '展开侧边栏 (Ctrl+\\)'"
          :title="isEn ? 'Show Sidebar (Ctrl+\\)' : '展开侧边栏 (Ctrl+\\)'"
          class="cb-surface fixed left-3 top-3 z-30 flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
          @click="settings.toggleSidebarCollapsed(false)"
        >
          <PanelLeftOpen class="h-4 w-4" />
        </button>
        <RouterView v-slot="{ Component }">
          <Transition name="cb-page" mode="out-in">
            <component :is="Component" />
          </Transition>
        </RouterView>
      </main>
    </div>
    <SearchModal />
    <ConfirmDialog />
    <ToastContainer />
    <RecordCelebrationOverlay />
    <AiMascotFloating />
    <SciFiIntroOverlay @state-change="introActive = $event" />
  </div>
</template>
