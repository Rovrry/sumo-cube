<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { BookOpen, Cpu, Settings, Timer } from 'lucide-vue-next'
import DockCometOverlay, { type DockCometTabMeta } from '@/components/common/DockCometOverlay.vue'
import { useI18n } from '@/i18n'
import { useSettingStore } from '@/stores/settingStore'
import { useSmartCubeStore } from '@/stores/smartCubeStore'
import { useUiStore } from '@/stores/uiStore'
import { triggerMobileHaptic, useViewportLayout } from '@/utils/mobileEnv'

const route = useRoute()
const router = useRouter()
const { t, isEn } = useI18n()
const settings = useSettingStore()
const ui = useUiStore()
const smartCube = useSmartCubeStore()
const { isNarrowPhone } = useViewportLayout()

const dockRef = ref<HTMLElement | null>(null)
const scrubClientX = ref<number | null>(null)
const scrubTargetPath = ref<string | null>(null)
const pendingTabPath = ref<string | null>(null)
const popTabPath = ref<string | null>(null)

let scrubPointerId = -1
let scrubStartX = 0
let scrubMoved = false
let popTimer: ReturnType<typeof setTimeout> | null = null
let navTimer: ReturnType<typeof setTimeout> | null = null

const isDark = computed(() => settings.themeMode !== 'light')
const isMono = computed(() => settings.accentTheme === 'mono')

const tabs = computed(() => [
  {
    path: '/',
    label: t('nav.library'),
    icon: BookOpen,
    testId: 'mobile-tab-library',
    colorDark: '#38BDF8',
    colorLight: '#0284C7'
  },
  {
    path: '/timer',
    label: t('nav.timer'),
    icon: Timer,
    testId: 'mobile-tab-timer',
    colorDark: '#FACC15',
    colorLight: '#D97706'
  },
  {
    path: '/smart-cube',
    label: t('nav.smartCube'),
    icon: Cpu,
    testId: 'mobile-tab-smart-cube',
    colorDark: '#34D399',
    colorLight: '#059669',
    badgeDot: smartCube.isConnected
  },
  {
    path: '/settings',
    label: isEn.value ? 'Settings' : '设置',
    icon: Settings,
    testId: 'mobile-tab-settings',
    colorDark: '#F472B6',
    colorLight: '#DB2777'
  }
])

const cometTabs = computed<DockCometTabMeta[]>(() =>
  tabs.value.map((tab) => ({
    id: tab.path,
    colorDark: tab.colorDark,
    colorLight: tab.colorLight
  }))
)

const routeTabPath = computed(() => {
  if (route.path === '/settings' || route.path === '/about') return '/settings'
  if (route.path === '/timer') return '/timer'
  if (route.path === '/smart-cube') return '/smart-cube'
  return '/'
})

const activeTabPath = computed(() => pendingTabPath.value ?? routeTabPath.value)

watch(routeTabPath, (actual) => {
  if (pendingTabPath.value === actual) {
    pendingTabPath.value = null
  }
})

function isTabActive(path: string): boolean {
  if (scrubTargetPath.value) return scrubTargetPath.value === path
  return activeTabPath.value === path
}

function tabActiveColor(tab: { colorDark: string; colorLight: string }): string {
  if (isMono.value) return isDark.value ? '#F4F4F5' : '#18181B'
  return isDark.value ? tab.colorDark : tab.colorLight
}

function triggerIconPop(path: string) {
  popTabPath.value = null
  if (popTimer !== null) clearTimeout(popTimer)
  requestAnimationFrame(() => {
    popTabPath.value = path
    popTimer = setTimeout(() => {
      popTabPath.value = null
      popTimer = null
    }, 460)
  })
}

function commitRoute(path: string) {
  ui.closeMobileDrawer()
  if (path === '/') {
    ui.closeMobileDetail()
  }
  if (route.path !== path) {
    void router.push(path)
  } else {
    pendingTabPath.value = null
  }
}

function goTab(path: string, fromScrub = false) {
  if (navTimer !== null) {
    clearTimeout(navTimer)
    navTimer = null
  }
  const changing = path !== activeTabPath.value
  if (changing) {
    // Update optimistic tab immediately so the parabolic comet launches on the very next VSync
    // with 0ms route-mount contention; commit route right as the comet lands (~185ms)!
    pendingTabPath.value = path
    triggerIconPop(path)
    if (fromScrub) {
      void triggerMobileHaptic('light')
      commitRoute(path)
      return
    }
    navTimer = setTimeout(() => {
      navTimer = null
      commitRoute(path)
    }, 185)
    return
  }
  commitRoute(path)
}

function resolveTabAtClientX(clientX: number): string | null {
  const dock = dockRef.value
  if (!dock) return null
  const rect = dock.getBoundingClientRect()
  if (rect.width < 10) return null
  const frac = Math.max(0, Math.min(0.9999, (clientX - rect.left) / rect.width))
  const idx = Math.floor(frac * tabs.value.length)
  return tabs.value[idx]?.path ?? null
}

function onDockPointerDown(e: PointerEvent) {
  if (e.button !== 0 || scrubPointerId !== -1) return
  scrubPointerId = e.pointerId
  scrubStartX = e.clientX
  scrubMoved = false
  window.addEventListener('pointermove', onWindowPointerMove)
  window.addEventListener('pointerup', onWindowPointerUp)
  window.addEventListener('pointercancel', onWindowPointerUp)
}

function onWindowPointerMove(e: PointerEvent) {
  if (e.pointerId !== scrubPointerId) return
  if (!scrubMoved && Math.abs(e.clientX - scrubStartX) < 10) return
  scrubMoved = true
  scrubClientX.value = e.clientX
  const hovered = resolveTabAtClientX(e.clientX)
  if (hovered && hovered !== scrubTargetPath.value) {
    scrubTargetPath.value = hovered
    void triggerMobileHaptic('light')
  }
}

function onWindowPointerUp(e: PointerEvent) {
  if (e.pointerId !== scrubPointerId) return
  scrubPointerId = -1
  window.removeEventListener('pointermove', onWindowPointerMove)
  window.removeEventListener('pointerup', onWindowPointerUp)
  window.removeEventListener('pointercancel', onWindowPointerUp)
  const committed = scrubMoved ? scrubTargetPath.value : null
  scrubClientX.value = null
  scrubTargetPath.value = null
  if (committed) {
    goTab(committed, true)
  }
  scrubMoved = false
}

onBeforeUnmount(() => {
  if (popTimer !== null) clearTimeout(popTimer)
  if (navTimer !== null) clearTimeout(navTimer)
  window.removeEventListener('pointermove', onWindowPointerMove)
  window.removeEventListener('pointerup', onWindowPointerUp)
  window.removeEventListener('pointercancel', onWindowPointerUp)
})
</script>

<template>
  <nav
    data-testid="mobile-tab-bar"
    :aria-label="isEn ? 'Primary Navigation' : '主导航'"
    class="pointer-events-none fixed inset-x-0 bottom-0 z-30 flex justify-center bg-transparent"
    :class="isNarrowPhone ? 'px-2.5' : 'px-4'"
    style="padding-bottom: max(0.85rem, var(--cb-safe-bottom, env(safe-area-inset-bottom, 0px)))"
  >
    <div
      ref="dockRef"
      role="radiogroup"
      aria-orientation="horizontal"
      :aria-label="isEn ? 'Primary Navigation' : '主导航'"
      class="cb-floating-dock pointer-events-auto relative mx-auto flex w-full max-w-[432px] touch-pan-y items-center justify-around gap-1"
      :class="isNarrowPhone ? 'rounded-[22px] p-1' : 'rounded-[26px] p-1.5'"
      @pointerdown="onDockPointerDown"
    >
      <DockCometOverlay
        :active-id="activeTabPath"
        :tabs="cometTabs"
        :is-dark="isDark"
        :is-mono="isMono"
        :scrub-client-x="scrubClientX"
        :scrub-target-id="scrubTargetPath"
      />
      <button
        v-for="tab in tabs"
        :key="tab.path"
        type="button"
        role="radio"
        :aria-checked="isTabActive(tab.path)"
        :data-testid="tab.testId"
        class="cb-floating-dock-tab relative z-20 flex flex-1 cursor-pointer select-none flex-col items-center justify-center gap-0.5 font-medium transition-colors duration-200"
        :class="isNarrowPhone ? 'min-h-[46px] rounded-[18px] px-1.5 py-1 text-[10.5px]' : 'min-h-[48px] rounded-[20px] px-2 py-1 text-[11px]'"
        :style="
          isTabActive(tab.path)
            ? { color: tabActiveColor(tab), fontWeight: 600 }
            : { color: 'var(--text-secondary)' }
        "
        @click="goTab(tab.path)"
      >
        <span
          class="relative inline-flex items-center justify-center transition-transform duration-200"
          :class="{ 'cb-dock-icon-pop': popTabPath === tab.path }"
        >
          <component
            :is="tab.icon"
            class="h-[20px] w-[20px]"
            :stroke-width="isTabActive(tab.path) ? 2.35 : 1.85"
          />
          <span
            v-if="tab.badgeDot"
            class="absolute -right-1.5 -top-0.5 h-2 w-2 rounded-full bg-emerald-500 ring-2 ring-[var(--bg-sidebar)]"
          />
        </span>
        <span class="relative truncate leading-tight">{{ tab.label }}</span>
      </button>
    </div>
  </nav>
</template>
