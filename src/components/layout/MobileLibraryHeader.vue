<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { ChevronDown, Info, Search, Sparkles, X } from 'lucide-vue-next'
import appIconUrl from '@/assets/app-icon.png'
import GlassLens from '@/components/common/GlassLens.vue'
import ModalWaterGlass from '@/components/common/ModalWaterGlass.vue'
import KeycapLocaleToggle from '@/components/common/KeycapLocaleToggle.vue'
import PixelThemeToggle from '@/components/common/PixelThemeToggle.vue'
import { ALL_MODES, MODE_LABELS, MODE_SHORT_LABELS } from '@/config/cubeModes'
import { useI18n } from '@/i18n'
import { useAiAssistantStore } from '@/stores/aiAssistantStore'
import { useCubeModeStore } from '@/stores/cubeModeStore'
import { useLibraryStore } from '@/stores/libraryStore'
import { useSettingStore } from '@/stores/settingStore'
import { useUiStore } from '@/stores/uiStore'
import { triggerMobileHaptic, useViewportLayout } from '@/utils/mobileEnv'
import { modalMorphHooks } from '@/utils/modalMorph'
import { resolveNextThemeMode, runLiquidThemeSweep, warmLiquidThemeSweep } from '@/utils/themeTransition'
import type { CubeMode, ModuleRecord } from '@/types/domain'

const { isEn, entityName, toggleLocale } = useI18n()
const aiAssistant = useAiAssistantStore()
const modeStore = useCubeModeStore()
const library = useLibraryStore()
const settings = useSettingStore()
const ui = useUiStore()
const { isNarrowPhone } = useViewportLayout()

const glassDisabled = computed(() => false)
const lastCfopModuleId = ref<number | null>(null)
const isDark = computed(() => settings.themeMode === 'dark')

const menuModalCardRef = ref<HTMLElement | null>(null)
const menuWaterGlassRef = ref<InstanceType<typeof ModalWaterGlass> | null>(null)
const menuSheenX = ref(50)
const menuSheenY = ref(20)

function updateMenuSheen(clientX: number, clientY: number) {
  const el = menuModalCardRef.value
  if (!el) return
  const rect = el.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return
  menuSheenX.value = Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100))
  menuSheenY.value = Math.max(0, Math.min(100, ((clientY - rect.top) / rect.height) * 100))
}

function handleMenuPointerDown(event: PointerEvent) {
  updateMenuSheen(event.clientX, event.clientY)
  menuWaterGlassRef.value?.handleTrail(event.clientX, event.clientY, true, false)
}

function handleMenuPointerMove(event: PointerEvent) {
  updateMenuSheen(event.clientX, event.clientY)
  const isDown = event.buttons > 0 || event.pointerType !== 'mouse'
  menuWaterGlassRef.value?.handleTrail(event.clientX, event.clientY, isDown, event.pointerType === 'mouse' && !isDown)
}

function handleMenuPointerEnd() {
  menuWaterGlassRef.value?.resetTrail()
}

function handleMenuTouchMove(event: TouchEvent) {
  const t = event.touches[0]
  if (!t) return
  updateMenuSheen(t.clientX, t.clientY)
  menuWaterGlassRef.value?.handleTrail(t.clientX, t.clientY, true, false)
}

function tileGlassStyle(active: boolean, activeExtra: Record<string, string | number> = {}) {
  if (active) {
    return {
      background: 'transparent',
      borderColor: isDark.value ? 'rgba(255, 255, 255, 0.24)' : 'rgba(15, 23, 42, 0.14)',
      boxShadow: isDark.value
        ? 'inset 0 1px 0 rgba(255, 255, 255, 0.22)'
        : 'inset 0 1px 0 rgba(255, 255, 255, 0.92)',
      color: 'var(--accent)',
      ...activeExtra
    }
  }
  return {
    background: isDark.value ? 'rgba(255, 255, 255, 0.055)' : 'rgba(255, 255, 255, 0.48)',
    borderColor: isDark.value ? 'rgba(255, 255, 255, 0.12)' : 'rgba(15, 23, 42, 0.09)',
    boxShadow: isDark.value
      ? 'inset 0 1px 0 rgba(255, 255, 255, 0.1)'
      : 'inset 0 1px 0 rgba(255, 255, 255, 0.85)',
    color: 'var(--text-primary)'
  }
}

interface MobileMethodEntry {
  key: string
  label: string
  color: string
  modules: ModuleRecord[]
  isCfopGroup: boolean
}

const mobileMethodEntries = computed<MobileMethodEntry[]>(() => {
  const entries: MobileMethodEntry[] = []
  let cfopEntry: MobileMethodEntry | null = null

  for (const mod of library.modules) {
    if (mod.folder?.trim() === 'CFOP') {
      if (!cfopEntry) {
        cfopEntry = {
          key: 'folder:CFOP',
          label: 'CFOP',
          color: '#2563EB',
          modules: [],
          isCfopGroup: true
        }
        entries.push(cfopEntry)
      }
      cfopEntry.modules.push(mod)
    } else {
      entries.push({
        key: `mod:${mod.id ?? mod.name}`,
        label: entityName(mod.name),
        color: mod.color,
        modules: [mod],
        isCfopGroup: false
      })
    }
  }
  return entries
})

const cfopModules = computed<ModuleRecord[]>(() =>
  mobileMethodEntries.value.find((e) => e.isCfopGroup)?.modules ?? []
)

const isCfopActive = computed<boolean>(() =>
  cfopModules.value.some((m) => m.id === library.selectedModuleId)
)

const activeMethodKey = computed<string | null>(() => {
  if (isCfopActive.value) return 'folder:CFOP'
  const found = mobileMethodEntries.value.find(
    (e) => !e.isCfopGroup && e.modules[0]?.id === library.selectedModuleId
  )
  return found?.key ?? null
})

const activeMethodEntry = computed<MobileMethodEntry | null>(
  () => mobileMethodEntries.value.find((e) => e.key === activeMethodKey.value) ?? mobileMethodEntries.value[0] ?? null
)

const activeModule = computed<ModuleRecord | null>(
  () => library.modules.find((m) => m.id === library.selectedModuleId) ?? null
)

const activeMethodTriggerLabel = computed(() => {
  if (isCfopActive.value && activeModule.value) {
    return `CFOP · ${entityName(activeModule.value.name)}`
  }
  return activeMethodEntry.value?.label ?? (isEn.value ? 'System' : '公式体系')
})

const activeMethodTriggerColor = computed(() => {
  if (activeModule.value?.color) return activeModule.value.color
  return activeMethodEntry.value?.color ?? 'var(--accent)'
})

const activeModuleSets = computed(() =>
  library.selectedModuleId ? library.getSetsByModule(library.selectedModuleId) : []
)

const activeSetRecord = computed(
  () => activeModuleSets.value.find((s) => s.id === library.selectedSetId) ?? activeModuleSets.value[0] ?? null
)

const menuTriggerCompactLabel = computed(() => {
  const modeLabel = MODE_SHORT_LABELS[modeStore.currentMode]
  return `${modeLabel} · ${activeMethodTriggerLabel.value}`
})

const menuHeaderSummary = computed(() => {
  const modeLabel = MODE_SHORT_LABELS[modeStore.currentMode]
  const setLabel = activeSetRecord.value ? entityName(activeSetRecord.value.name) : ''
  return setLabel ? `${modeLabel} · ${activeMethodTriggerLabel.value} · ${setLabel}` : `${modeLabel} · ${activeMethodTriggerLabel.value}`
})

const methodsLayoutKey = computed(() => mobileMethodEntries.value.map((e) => e.key).join(','))
const cfopLayoutKey = computed(() => cfopModules.value.map((m) => m.id ?? '').join(','))
const setsLayoutKey = computed(() => activeModuleSets.value.map((s) => s.id ?? '').join(','))

function getEntryProgress(entry: MobileMethodEntry): { mastered: number; total: number } {
  let mastered = 0
  let total = 0
  for (const m of entry.modules) {
    if (!m.id) continue
    const p = library.getModuleProgress(m.id)
    mastered += p.mastered
    total += p.total
  }
  return { mastered, total }
}

async function switchMode(mode: CubeMode) {
  void triggerMobileHaptic('light')
  if (modeStore.currentMode !== mode) {
    modeStore.setMode(mode)
    await library.loadMode(mode)
    ui.closeMobileDetail()
  }
}

function selectModule(moduleId: number) {
  void triggerMobileHaptic('light')
  if (cfopModules.value.some((m) => m.id === moduleId)) {
    lastCfopModuleId.value = moduleId
  }
  library.selectedModuleId = moduleId
  const modSets = library.getSetsByModule(moduleId)
  const defaultSet = modSets.find((s) => s.type === 'builtIn') ?? modSets[0]
  library.selectedSetId = defaultSet?.id ?? null
  const firstState = defaultSet?.id ? library.getStatesBySet(defaultSet.id)[0] : undefined
  library.selectedStateId = firstState?.id ?? null
  ui.closeMobileDetail()
}

function selectMethodEntry(entry: MobileMethodEntry) {
  if (entry.isCfopGroup) {
    if (!isCfopActive.value) {
      const target =
        entry.modules.find((m) => m.id === lastCfopModuleId.value) ??
        entry.modules[0]
      if (target?.id != null) {
        selectModule(target.id)
      }
    }
    return
  }
  const modId = entry.modules[0]?.id
  if (modId != null) {
    selectModule(modId)
  }
}

function selectSet(setId: number) {
  void triggerMobileHaptic('light')
  library.selectedSetId = setId
  const firstState = library.getStatesBySet(setId)[0]
  library.selectedStateId = firstState?.id ?? null
  ui.closeMobileDetail()
  ui.closeMobileLibraryPicker()
}

function toggleTheme(event: MouseEvent) {
  void triggerMobileHaptic('light')
  const nextMode = resolveNextThemeMode(settings.themeMode)
  const control = (event.currentTarget as Element | null) ?? null
  void runLiquidThemeSweep(
    async () => {
      settings.setThemeMode(nextMode)
      await nextTick()
    },
    {
      control,
      targetMode: nextMode,
      style: settings.themeTransitionStyle
    }
  )
}

onMounted(() => {
  window.setTimeout(() => {
    warmLiquidThemeSweep()
  }, 420)
})

onBeforeUnmount(() => {
  ui.closeMobileLibraryPicker()
})
</script>

<template>
  <!-- Ultra-Slim Single-Row Mobile Header (All 3 selectors unified behind 1 morphing pill button!) -->
  <div
    data-testid="mobile-library-header"
    class="cb-toolbar flex shrink-0 items-center justify-between border-b"
    :class="isNarrowPhone ? 'gap-1.5 px-3 py-2' : 'gap-2.5 px-3.5 py-2.5'"
    style="border-color: var(--border-subtle)"
  >
    <!-- Left: Brand Avatar + Single Unified Selector Pill (3x3 · Method ▾) -->
    <div class="flex min-w-0 flex-1 items-center" :class="isNarrowPhone ? 'gap-2' : 'gap-2.5'">
      <button
        type="button"
        data-testid="mobile-brand-about-btn"
        class="flex shrink-0 cursor-pointer items-center gap-2 rounded-xl transition-transform active:scale-95"
        :aria-label="isEn ? 'About SuMo' : '关于素魔'"
        @click="ui.openAbout()"
      >
        <img
          :src="appIconUrl"
          :alt="isEn ? 'SuMo' : '素魔'"
          class="h-9 w-9 shrink-0 rounded-[11px] border object-cover shadow-sm"
          style="background: #ffffff; border-color: var(--border-subtle)"
        />
      </button>

      <button
        type="button"
        data-testid="mobile-library-menu-btn"
        :aria-expanded="ui.mobileLibraryPicker === 'menu'"
        class="cb-glass-action-btn inline-flex h-9 min-w-0 max-w-full cursor-pointer items-center gap-1.5 rounded-full border px-3 text-left transition-transform active:scale-95"
        style="background: var(--bg-surface); border-color: var(--border-subtle)"
        @click="ui.openMobileLibraryPicker()"
      >
        <span
          class="h-2 w-2 shrink-0 rounded-full"
          :style="{ backgroundColor: activeMethodTriggerColor }"
        />
        <span class="truncate text-xs font-bold tracking-tight" style="color: var(--text-primary)">
          {{ menuTriggerCompactLabel }}
        </span>
        <ChevronDown
          class="h-3.5 w-3.5 shrink-0 transition-transform duration-200"
          :class="ui.mobileLibraryPicker === 'menu' ? 'rotate-180' : ''"
          style="color: var(--text-muted)"
        />
      </button>
    </div>

    <!-- Right Utility Actions -->
    <div class="flex shrink-0 items-center" :class="isNarrowPhone ? 'gap-1' : 'gap-1.5'">
      <button
        type="button"
        data-testid="mobile-ai-assistant-btn"
        :aria-label="isEn ? 'AI Assistant' : 'AI 对话助手'"
        class="flex items-center justify-center rounded-xl border transition-transform active:scale-95"
        :class="isNarrowPhone ? 'h-8 w-8' : 'h-9 w-9'"
        style="background: var(--accent-soft); border-color: color-mix(in srgb, var(--accent) 34%, var(--border-subtle)); color: var(--accent)"
        @click="aiAssistant.openModal()"
      >
        <Sparkles class="h-4 w-4" />
      </button>
      <button
        type="button"
        data-testid="workspace-mobile-search-btn"
        :aria-label="isEn ? 'Search Cases' : '搜索公式'"
        class="cb-btn-ghost flex items-center justify-center rounded-xl"
        :class="isNarrowPhone ? 'h-8 w-8' : 'h-9 w-9'"
        @click="ui.searchOpen = true"
      >
        <Search class="h-4 w-4" />
      </button>
      <PixelThemeToggle
        test-id="mobile-theme-toggle"
        :size="isNarrowPhone ? 'sm' : 'md'"
        :is-dark="settings.themeMode === 'dark'"
        :aria-label="isEn ? 'Switch Theme' : '切换深浅主题'"
        @warm="(el) => warmLiquidThemeSweep(el)"
        @toggle="toggleTheme"
      />
      <KeycapLocaleToggle
        test-id="mobile-locale-toggle"
        :size="isNarrowPhone ? 'sm' : 'md'"
        :locale="settings.locale"
        :aria-label="isEn ? 'Switch Language' : '切换中英文'"
        @toggle="toggleLocale"
      />
      <button
        v-if="!isNarrowPhone"
        type="button"
        data-testid="mobile-header-about-btn"
        :aria-label="isEn ? 'About' : '关于'"
        class="cb-btn-ghost flex h-9 w-9 items-center justify-center rounded-xl"
        @click="ui.openAbout()"
      >
        <Info class="h-4 w-4" />
      </button>
    </div>

    <!-- Unified In-Place Morphing Secondary Popup (Cube Order + Algorithm Systems/CFOP + Case Groups) -->
    <Teleport to="body">
      <Transition :css="false" v-bind="modalMorphHooks">
        <div
          v-if="ui.mobileLibraryPicker === 'menu'"
          data-testid="mobile-library-menu-modal"
          class="fixed inset-0 z-[120] flex items-start justify-center bg-black/48 px-3 pb-6 sm:px-6"
          style="
            padding-top: max(1rem, calc(var(--cb-safe-top, env(safe-area-inset-top, 0px)) + 0.55rem));
            padding-bottom: max(1.25rem, calc(var(--cb-safe-bottom, env(safe-area-inset-bottom, 0px)) + 0.65rem));
          "
          @click.self="ui.closeMobileLibraryPicker()"
        >
          <div
            ref="menuModalCardRef"
            data-water-glass-modal="true"
            class="cb-menu-liquid-modal relative flex max-h-[82dvh] w-full max-w-md flex-col overflow-hidden rounded-[26px] border shadow-2xl"
            :style="{
              '--cb-sheen-x': `${menuSheenX}%`,
              '--cb-sheen-y': `${menuSheenY}%`,
              isolation: 'isolate',
              transform: 'translateZ(0)',
              background: isDark ? '#12151f' : '#f4f7fc',
              borderColor: isDark ? 'rgba(255, 255, 255, 0.2)' : 'rgba(255, 255, 255, 0.72)'
            }"
            @pointerdown.capture="handleMenuPointerDown"
            @pointermove.capture="handleMenuPointerMove"
            @pointerup.capture="handleMenuPointerEnd"
            @pointercancel.capture="handleMenuPointerEnd"
            @pointerleave="handleMenuPointerEnd"
            @touchmove.capture.passive="handleMenuTouchMove"
            @touchend.capture="handleMenuPointerEnd"
          >
            <!-- Layer 0: Live Shallow-Water Optical Liquid Glass Backdrop -->
            <ModalWaterGlass
              ref="menuWaterGlassRef"
              :source-el="null"
              :is-dark="isDark"
            />

            <!-- Layer 1: Translucent Crystal Veil -->
            <div
              aria-hidden="true"
              data-modal-bg-layer="true"
              class="pointer-events-none absolute inset-0 z-[1]"
              :style="{
                background: isDark
                  ? 'linear-gradient(165deg, rgba(22, 26, 36, 0.56) 0%, rgba(14, 17, 25, 0.72) 100%)'
                  : 'linear-gradient(165deg, rgba(255, 255, 255, 0.66) 0%, rgba(242, 246, 252, 0.78) 100%)'
              }"
            />

            <!-- Layer 2: Specular Edge Bevel & Pointer-Tracking Sheen -->
            <div
              aria-hidden="true"
              data-modal-bg-layer="true"
              class="pointer-events-none absolute inset-0 z-[2] rounded-[26px]"
              :style="{
                background: isDark
                  ? 'radial-gradient(240px circle at var(--cb-sheen-x, 50%) var(--cb-sheen-y, 20%), rgba(255, 255, 255, 0.14) 0%, rgba(255, 255, 255, 0.03) 42%, transparent 72%)'
                  : 'radial-gradient(240px circle at var(--cb-sheen-x, 50%) var(--cb-sheen-y, 20%), rgba(255, 255, 255, 0.56) 0%, rgba(255, 255, 255, 0.14) 44%, transparent 72%)',
                boxShadow: isDark
                  ? 'inset 0 1px 0 rgba(255, 255, 255, 0.28), inset 0 -1px 0 rgba(255, 255, 255, 0.06)'
                  : 'inset 0 1px 0 rgba(255, 255, 255, 0.95), inset 0 -1px 0 rgba(15, 23, 42, 0.06)'
              }"
            />

            <!-- Layer 3: Foreground Interactive Liquid-Glass Content -->
            <div class="relative z-10 flex min-h-0 flex-1 flex-col">
            <!-- Popup Header -->
            <div
              class="flex shrink-0 items-center justify-between gap-2 border-b px-4 py-3"
              :style="{ borderColor: isDark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(15, 23, 42, 0.09)' }"
            >
              <div class="flex min-w-0 items-center gap-2">
                <span
                  class="h-2.5 w-2.5 shrink-0 rounded-full"
                  :style="{ backgroundColor: activeMethodTriggerColor }"
                />
                <span class="truncate text-xs font-bold" style="color: var(--text-primary)">
                  {{ menuHeaderSummary }}
                </span>
              </div>
              <button
                type="button"
                data-testid="mobile-library-menu-close"
                :aria-label="isEn ? 'Close' : '关闭'"
                class="cb-glass-action-btn flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full"
                @click="ui.closeMobileLibraryPicker()"
              >
                <X class="h-4 w-4" />
              </button>
            </div>

            <!-- Unified Scrollable Body: 1. Cube Order -> 2. Algorithm Systems (+ CFOP) -> 3. Case Groups -->
            <div class="cb-scroll min-h-0 flex-1 space-y-4 overflow-y-auto overflow-x-hidden p-4">
              <!-- Section 1: Cube Order (2x2 / 3x3 / 4x4) -->
              <div>
                <div class="mb-2 text-[11px] font-semibold" style="color: var(--text-muted)">
                  {{ isEn ? 'Cube Order' : '魔方阶数' }}
                </div>
                <div
                  role="radiogroup"
                  aria-orientation="horizontal"
                  :aria-label="isEn ? 'Cube Mode' : '魔方阶数'"
                  data-glass-host=""
                  class="relative grid grid-cols-3 gap-2"
                  style="--cb-segmented-inactive-color: var(--text-secondary)"
                >
                  <GlassLens
                    :value="modeStore.currentMode"
                    orientation="grid"
                    :drag-select="true"
                    :disabled="glassDisabled"
                  />
                  <button
                    v-for="mode in ALL_MODES"
                    :key="mode"
                    type="button"
                    role="radio"
                    :aria-checked="modeStore.currentMode === mode"
                    :data-testid="`mobile-cube-mode-${mode}`"
                    class="relative flex h-11 cursor-pointer select-none items-center justify-center gap-1.5 rounded-xl border px-2 transition-colors"
                    :style="tileGlassStyle(modeStore.currentMode === mode, { fontWeight: 700 })"
                    @click="switchMode(mode)"
                  >
                    <span
                      v-if="modeStore.currentMode === mode"
                      aria-hidden="true"
                      data-glass-highlight=""
                      class="cb-glass-active-tab pointer-events-none absolute inset-0 rounded-xl"
                    />
                    <span class="relative z-20 font-mono text-xs font-bold">{{ MODE_SHORT_LABELS[mode] }}</span>
                    <span class="relative z-20 text-[11px] opacity-75">
                      {{ isEn ? '' : MODE_LABELS[mode].split(' ')[0] }}
                    </span>
                  </button>
                </div>
              </div>

              <!-- Section 2: Algorithm Systems (+ CFOP F2L / OLL / PLL) -->
              <div class="border-t pt-3.5" :style="{ borderColor: isDark ? 'rgba(255, 255, 255, 0.11)' : 'rgba(15, 23, 42, 0.08)' }">
                <div class="mb-2 text-[11px] font-semibold" style="color: var(--text-muted)">
                  {{ isEn ? 'Algorithm Systems' : '公式体系' }}
                </div>
                <div
                  role="radiogroup"
                  aria-orientation="horizontal"
                  :aria-label="isEn ? 'Algorithm Systems' : '公式体系'"
                  data-glass-host=""
                  data-testid="mobile-methods-strip"
                  class="relative grid grid-cols-2 gap-2"
                  style="--cb-segmented-inactive-color: var(--text-secondary)"
                >
                  <GlassLens
                    :value="activeMethodKey"
                    orientation="grid"
                    :drag-select="true"
                    :touch-hold-ms="170"
                    :layout-key="methodsLayoutKey"
                    :disabled="glassDisabled"
                  />
                  <button
                    v-for="entry in mobileMethodEntries"
                    :key="entry.key"
                    type="button"
                    role="radio"
                    :aria-checked="activeMethodKey === entry.key"
                    :data-testid="entry.isCfopGroup ? 'mobile-method-cfop' : `mobile-method-${entry.modules[0]?.id ?? entry.key}`"
                    class="relative flex min-h-[40px] cursor-pointer select-none items-center justify-between gap-2 rounded-xl border px-3 py-1.5 text-left transition-colors"
                    :style="tileGlassStyle(activeMethodKey === entry.key)"
                    @click="selectMethodEntry(entry)"
                  >
                    <span
                      v-if="activeMethodKey === entry.key"
                      aria-hidden="true"
                      data-glass-highlight=""
                      class="cb-glass-active-tab pointer-events-none absolute inset-0 rounded-xl"
                    />
                    <div class="relative z-20 flex min-w-0 items-center gap-1.5">
                      <span class="h-2 w-2 shrink-0 rounded-full" :style="{ backgroundColor: entry.color }" />
                      <span class="truncate text-xs font-semibold">{{ entry.label }}</span>
                    </div>
                    <span class="relative z-20 shrink-0 font-mono text-[10.5px] opacity-75">
                      {{ getEntryProgress(entry).mastered }}/{{ getEntryProgress(entry).total }}
                    </span>
                  </button>
                </div>

                <!-- CFOP Stage Switcher (F2L / OLL / PLL) -->
                <div
                  v-if="isCfopActive && cfopModules.length > 1"
                  data-testid="mobile-cfop-stage-strip"
                  role="radiogroup"
                  aria-orientation="horizontal"
                  :aria-label="isEn ? 'CFOP Stages' : 'CFOP 阶段'"
                  data-glass-host=""
                  class="relative mt-2 grid gap-2"
                  :style="{
                    gridTemplateColumns: `repeat(${cfopModules.length}, minmax(0, 1fr))`,
                    '--cb-segmented-inactive-color': 'var(--text-secondary)'
                  }"
                >
                  <GlassLens
                    :value="library.selectedModuleId"
                    orientation="grid"
                    :drag-select="true"
                    :layout-key="cfopLayoutKey"
                    :disabled="glassDisabled"
                  />
                  <button
                    v-for="mod in cfopModules"
                    :key="mod.id"
                    type="button"
                    role="radio"
                    :aria-checked="library.selectedModuleId === mod.id"
                    :data-testid="`mobile-cfop-stage-${mod.name.toLowerCase()}`"
                    class="relative flex h-10 cursor-pointer select-none items-center justify-center gap-1.5 rounded-xl border px-2 transition-colors"
                    :style="tileGlassStyle(library.selectedModuleId === mod.id, { fontWeight: 700 })"
                    @click="selectModule(mod.id!)"
                  >
                    <span
                      v-if="library.selectedModuleId === mod.id"
                      aria-hidden="true"
                      data-glass-highlight=""
                      class="cb-glass-active-tab pointer-events-none absolute inset-0 rounded-xl"
                    />
                    <span class="relative z-20 h-1.5 w-1.5 rounded-full" :style="{ backgroundColor: mod.color }" />
                    <span class="relative z-20 text-xs font-semibold">{{ entityName(mod.name) }}</span>
                    <span class="relative z-20 font-mono text-[10px] opacity-75">
                      {{ library.getModuleProgress(mod.id!).mastered }}/{{ library.getModuleProgress(mod.id!).total }}
                    </span>
                  </button>
                </div>
              </div>

              <!-- Section 3: State Sets / Sub-groups -->
              <div v-if="activeModuleSets.length > 0" class="border-t pt-3.5" :style="{ borderColor: isDark ? 'rgba(255, 255, 255, 0.11)' : 'rgba(15, 23, 42, 0.08)' }">
                <div class="mb-2 text-[11px] font-semibold" style="color: var(--text-muted)">
                  {{ isEn ? 'Case Groups' : '状态分组' }}
                </div>
                <div
                  role="radiogroup"
                  aria-orientation="vertical"
                  :aria-label="isEn ? 'State Sets' : '状态集分组'"
                  data-glass-host=""
                  data-testid="mobile-sets-strip"
                  class="relative grid grid-cols-2 gap-2"
                  style="--cb-segmented-inactive-color: var(--text-secondary)"
                >
                  <GlassLens
                    :value="library.selectedSetId"
                    orientation="grid"
                    :drag-select="true"
                    :touch-hold-ms="170"
                    :layout-key="setsLayoutKey"
                    :disabled="glassDisabled"
                  />
                  <button
                    v-for="s in activeModuleSets"
                    :key="s.id"
                    type="button"
                    role="radio"
                    :aria-checked="library.selectedSetId === s.id"
                    :data-testid="`mobile-set-${s.id}`"
                    class="relative flex min-h-[38px] cursor-pointer select-none items-center justify-between gap-2 rounded-xl border px-3 py-1.5 text-left transition-colors"
                    :style="tileGlassStyle(library.selectedSetId === s.id, { fontWeight: 600 })"
                    @click="selectSet(s.id!)"
                  >
                    <span
                      v-if="library.selectedSetId === s.id"
                      aria-hidden="true"
                      data-glass-highlight=""
                      class="cb-glass-active-tab pointer-events-none absolute inset-0 rounded-xl"
                    />
                    <span class="relative z-20 truncate text-xs">{{ entityName(s.name) }}</span>
                    <span class="relative z-20 shrink-0 font-mono text-[10.5px] opacity-75">
                      {{ library.getStatesBySet(s.id!).length }}
                    </span>
                  </button>
                </div>
              </div>
            </div>

            <!-- Compact Done Footer -->
            <div
              class="flex shrink-0 items-center justify-end border-t px-4 py-2.5"
              :style="{ borderColor: isDark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(15, 23, 42, 0.09)' }"
            >
              <button
                type="button"
                data-testid="mobile-library-menu-done"
                class="cb-btn-primary rounded-xl px-4 py-1.5 text-xs font-semibold shadow-lg"
                @click="ui.closeMobileLibraryPicker()"
              >
                {{ isEn ? 'Done' : '完成' }}
              </button>
            </div>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>
