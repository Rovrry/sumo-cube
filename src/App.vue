<script setup lang="ts">
import { onBeforeUnmount, onMounted } from 'vue'
import { RouterView } from 'vue-router'
import DesktopSidebar from '@/components/layout/DesktopSidebar.vue'
import LiquidGlassDefs from '@/components/common/LiquidGlassDefs.vue'
import SearchModal from '@/components/common/SearchModal.vue'
import ConfirmDialog from '@/components/common/ConfirmDialog.vue'
import ToastContainer from '@/components/common/ToastContainer.vue'
import { useCubeModeStore } from '@/stores/cubeModeStore'
import { useLibraryStore } from '@/stores/libraryStore'
import { useSettingStore } from '@/stores/settingStore'
import { useUiStore } from '@/stores/uiStore'

const modeStore = useCubeModeStore()
const library = useLibraryStore()
const settings = useSettingStore()
const ui = useUiStore()

function handleGlobalKeydown(e: KeyboardEvent) {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault()
    ui.searchOpen = !ui.searchOpen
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
  <div class="cb-app-shell relative flex h-screen w-screen overflow-hidden">
    <LiquidGlassDefs v-if="settings.surfaceMaterial === 'liquid'" />

    <!-- Luminous ambient backdrop layer so Apple Liquid Glass visibly refracts & lenses background light -->
    <div v-if="settings.surfaceMaterial === 'liquid'" class="cb-ambient-wallpaper" aria-hidden="true">
      <div class="cb-ambient-orb cb-ambient-orb--1" />
      <div class="cb-ambient-orb cb-ambient-orb--2" />
      <div class="cb-ambient-orb cb-ambient-orb--3" />
      <div class="cb-ambient-orb cb-ambient-orb--4" />
      <div class="cb-ambient-ribbon" />
    </div>

    <DesktopSidebar class="relative z-10" />
    <main class="relative z-10 flex h-full min-w-0 flex-1 overflow-hidden">
      <RouterView v-slot="{ Component }">
        <Transition name="cb-page" mode="out-in">
          <component :is="Component" />
        </Transition>
      </RouterView>
    </main>
    <SearchModal />
    <ConfirmDialog />
    <ToastContainer />
  </div>
</template>
