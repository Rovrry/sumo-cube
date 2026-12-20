<script setup lang="ts">
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { BookOpen, Cpu, Settings, Timer } from 'lucide-vue-next'
import GlassLens from '@/components/common/GlassLens.vue'
import { useI18n } from '@/i18n'
import { useSettingStore } from '@/stores/settingStore'
import { useSmartCubeStore } from '@/stores/smartCubeStore'
import { useUiStore } from '@/stores/uiStore'
import { triggerMobileHaptic } from '@/utils/mobileEnv'

const route = useRoute()
const router = useRouter()
const { t, isEn } = useI18n()
const settings = useSettingStore()
const ui = useUiStore()
const smartCube = useSmartCubeStore()

const tabs = computed(() => [
  {
    path: '/',
    label: t('nav.library'),
    icon: BookOpen,
    testId: 'mobile-tab-library'
  },
  {
    path: '/timer',
    label: t('nav.timer'),
    icon: Timer,
    testId: 'mobile-tab-timer'
  },
  {
    path: '/smart-cube',
    label: t('nav.smartCube'),
    icon: Cpu,
    testId: 'mobile-tab-smart-cube',
    badgeDot: smartCube.isConnected
  },
  {
    path: '/settings',
    label: isEn.value ? 'Settings' : '设置',
    icon: Settings,
    testId: 'mobile-tab-settings'
  }
])

const activeTabPath = computed(() => {
  if (route.path === '/settings' || route.path === '/about') return '/settings'
  if (route.path === '/timer') return '/timer'
  if (route.path === '/smart-cube') return '/smart-cube'
  return '/'
})

function isTabActive(path: string): boolean {
  return activeTabPath.value === path
}

function goTab(path: string) {
  void triggerMobileHaptic('light')
  ui.closeMobileDrawer()
  if (path === '/') {
    ui.closeMobileDetail()
  }
  if (route.path !== path) {
    void router.push(path)
  }
}
</script>

<template>
  <nav
    data-testid="mobile-tab-bar"
    :aria-label="isEn ? 'Primary Navigation' : '主导航'"
    class="cb-glass-sidebar z-30 shrink-0 border-t px-3 pt-1.5"
    style="border-color: var(--border-subtle); padding-bottom: max(0.5rem, env(safe-area-inset-bottom))"
  >
    <div
      role="radiogroup"
      aria-orientation="horizontal"
      :aria-label="isEn ? 'Primary Navigation' : '主导航'"
      data-glass-host=""
      class="cb-segmented mx-auto flex max-w-xl items-center justify-around gap-1 rounded-2xl p-1"
      style="--cb-segmented-inactive-color: var(--text-secondary)"
    >
      <GlassLens
        :value="activeTabPath"
        orientation="horizontal"
        :drag-select="true"
        :disabled="settings.themeTransitionStyle === 'classic'"
      />
      <button
        v-for="tab in tabs"
        :key="tab.path"
        type="button"
        role="radio"
        :aria-checked="isTabActive(tab.path)"
        :data-testid="tab.testId"
        class="relative flex min-h-[46px] flex-1 cursor-pointer select-none flex-col items-center justify-center gap-0.5 rounded-xl px-2 py-1 text-[11px] font-medium transition-colors"
        :style="
          isTabActive(tab.path)
            ? { color: 'var(--accent)', fontWeight: 600 }
            : { color: 'var(--text-secondary)' }
        "
        @click="goTab(tab.path)"
      >
        <span
          v-if="isTabActive(tab.path)"
          aria-hidden="true"
          data-glass-highlight=""
          class="cb-glass-active-tab pointer-events-none absolute inset-0 rounded-xl"
        />
        <span class="relative z-20 inline-flex items-center justify-center">
          <component :is="tab.icon" class="h-[19px] w-[19px]" />
          <span
            v-if="tab.badgeDot"
            class="absolute -right-1.5 -top-0.5 h-2 w-2 rounded-full bg-emerald-500 ring-2 ring-[var(--bg-sidebar)]"
          />
        </span>
        <span class="relative z-20 truncate">{{ tab.label }}</span>
      </button>
    </div>
  </nav>
</template>
