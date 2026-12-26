<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { Box, ChevronDown, FolderOpen, Info, Layers, Search, X } from 'lucide-vue-next'
import appIconUrl from '@/assets/app-icon.png'
import GlassLens from '@/components/common/GlassLens.vue'
import KeycapLocaleToggle from '@/components/common/KeycapLocaleToggle.vue'
import PixelThemeToggle from '@/components/common/PixelThemeToggle.vue'
import { ALL_MODES, MODE_LABELS, MODE_SHORT_LABELS } from '@/config/cubeModes'
import { useI18n } from '@/i18n'
import { useCubeModeStore } from '@/stores/cubeModeStore'
import { useLibraryStore } from '@/stores/libraryStore'
import { useSettingStore } from '@/stores/settingStore'
import { useUiStore } from '@/stores/uiStore'
import { triggerMobileHaptic, useViewportLayout } from '@/utils/mobileEnv'
import { modalMorphHooks } from '@/utils/modalMorph'
import { resolveNextThemeMode, runLiquidThemeSweep, warmLiquidThemeSweep } from '@/utils/themeTransition'
import type { CubeMode, ModuleRecord } from '@/types/domain'

const { isEn, entityName, toggleLocale } = useI18n()
const modeStore = useCubeModeStore()
const library = useLibraryStore()
const settings = useSettingStore()
const ui = useUiStore()
const { isNarrowPhone } = useViewportLayout()

const glassDisabled = computed(() => false)
const lastCfopModuleId = ref<number | null>(null)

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

const activeMethodTriggerProgress = computed(() => {
  if (isCfopActive.value && activeModule.value?.id != null) {
    return library.getModuleProgress(activeModule.value.id)
  }
  if (activeMethodEntry.value) {
    return getEntryProgress(activeMethodEntry.value)
  }
  return { mastered: 0, total: 0 }
})

const activeModuleSets = computed(() =>
  library.selectedModuleId ? library.getSetsByModule(library.selectedModuleId) : []
)

const activeSetRecord = computed(
  () => activeModuleSets.value.find((s) => s.id === library.selectedSetId) ?? activeModuleSets.value[0] ?? null
)

const activeSetCount = computed(() =>
  activeSetRecord.value?.id != null ? library.getStatesBySet(activeSetRecord.value.id).length : 0
)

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
  ui.closeMobileLibraryPicker()
}

function selectModule(moduleId: number, closeAfter = true) {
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
  if (closeAfter) {
    ui.closeMobileLibraryPicker()
  }
}

function selectMethodEntry(entry: MobileMethodEntry) {
  if (entry.isCfopGroup) {
    if (!isCfopActive.value) {
      const target =
        entry.modules.find((m) => m.id === lastCfopModuleId.value) ??
        entry.modules[0]
      if (target?.id != null) {
        // Keep modal open so the user can pick F2L / OLL / PLL right below
        selectModule(target.id, false)
      }
    }
    return
  }
  const modId = entry.modules[0]?.id
  if (modId != null) {
    selectModule(modId, true)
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
  // Pre-warm liquid theme sweep shaders lazily so the very first tap on Android animates smoothly
  window.setTimeout(() => {
    warmLiquidThemeSweep()
  }, 420)
})

onBeforeUnmount(() => {
  ui.closeMobileLibraryPicker()
})
</script>

<template>
  <div
    data-testid="mobile-library-header"
    class="cb-toolbar flex shrink-0 flex-col border-b"
    :class="isNarrowPhone ? 'gap-1.5 px-3 pb-2' : 'gap-2 px-3.5 pb-2.5'"
    style="border-color: var(--border-subtle)"
  >
    <!-- Row 1: Brand + Compact Cube Mode Modal Trigger (Left) + Quick Actions (Right) -->
    <div class="flex items-center justify-between" :class="isNarrowPhone ? 'gap-2' : 'gap-2.5'">
      <div class="flex min-w-0 items-center" :class="isNarrowPhone ? 'gap-2' : 'gap-2.5'">
        <button
          type="button"
          data-testid="mobile-brand-about-btn"
          class="flex min-w-0 shrink-0 cursor-pointer items-center gap-2 rounded-xl transition-transform active:scale-95"
          :aria-label="isEn ? 'About SuMo' : '关于素魔'"
          @click="ui.openAbout()"
        >
          <img
            :src="appIconUrl"
            :alt="isEn ? 'SuMo' : '素魔'"
            class="shrink-0 border object-cover shadow-sm"
            :class="isNarrowPhone ? 'h-9 w-9 rounded-[11px]' : 'h-9 w-9 rounded-xl'"
            style="background: #ffffff; border-color: var(--border-subtle)"
          />
          <span
            v-if="!isNarrowPhone"
            class="truncate text-sm font-bold tracking-tight"
            style="color: var(--text-primary)"
          >
            {{ isEn ? 'SuMo' : '素魔' }}
          </span>
        </button>

        <!-- Compact Cube Mode Trigger Pill -> Opens Secondary Modal #1 -->
        <button
          type="button"
          data-testid="mobile-mode-picker-btn"
          :aria-expanded="ui.mobileLibraryPicker === 'mode'"
          class="cb-glass-action-btn inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border px-2.5 text-xs font-bold transition-transform active:scale-95"
          style="background: var(--bg-surface); border-color: var(--border-subtle); color: var(--text-primary)"
          @click="ui.openMobileLibraryPicker('mode')"
        >
          <Box class="h-3.5 w-3.5 shrink-0" style="color: var(--accent)" />
          <span>{{ MODE_SHORT_LABELS[modeStore.currentMode] }}</span>
          <ChevronDown
            class="h-3 w-3 shrink-0 transition-transform duration-200"
            :class="ui.mobileLibraryPicker === 'mode' ? 'rotate-180' : ''"
            style="color: var(--text-muted)"
          />
        </button>
      </div>

      <!-- Right Utility Actions -->
      <div class="flex shrink-0 items-center" :class="isNarrowPhone ? 'gap-1' : 'gap-1.5'">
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
    </div>

    <!-- Row 2: Ultra-Compact Dual-Pill Bar (Algorithm System + State Set -> Open Secondary Modals #2 & #3) -->
    <div
      class="grid gap-1.5"
      :class="activeModuleSets.length > 0 ? 'grid-cols-2' : 'grid-cols-1'"
    >
      <!-- Trigger #2: Algorithm Systems (+ CFOP F2L/OLL/PLL inside modal) -->
      <button
        type="button"
        data-testid="mobile-method-picker-btn"
        :aria-expanded="ui.mobileLibraryPicker === 'method'"
        class="cb-glass-action-btn flex h-9 min-w-0 cursor-pointer items-center justify-between gap-1.5 rounded-xl border px-2.5 text-left transition-transform active:scale-[0.98]"
        style="background: var(--bg-surface); border-color: var(--border-subtle)"
        @click="ui.openMobileLibraryPicker('method')"
      >
        <div class="flex min-w-0 items-center gap-1.5">
          <span
            class="h-2 w-2 shrink-0 rounded-full"
            :style="{ backgroundColor: activeMethodTriggerColor }"
          />
          <span class="truncate text-xs font-semibold" style="color: var(--text-primary)">
            {{ activeMethodTriggerLabel }}
          </span>
        </div>
        <div class="flex shrink-0 items-center gap-1">
          <span class="font-mono text-[10.5px] font-medium tabular-nums" style="color: var(--text-muted)">
            {{ activeMethodTriggerProgress.mastered }}/{{ activeMethodTriggerProgress.total }}
          </span>
          <ChevronDown
            class="h-3 w-3 shrink-0 transition-transform duration-200"
            :class="ui.mobileLibraryPicker === 'method' ? 'rotate-180' : ''"
            style="color: var(--text-muted)"
          />
        </div>
      </button>

      <!-- Trigger #3: State Sets / Sub-groups -->
      <button
        v-if="activeModuleSets.length > 0"
        type="button"
        data-testid="mobile-set-picker-btn"
        :aria-expanded="ui.mobileLibraryPicker === 'set'"
        class="cb-glass-action-btn flex h-9 min-w-0 cursor-pointer items-center justify-between gap-1.5 rounded-xl border px-2.5 text-left transition-transform active:scale-[0.98]"
        style="background: var(--bg-surface); border-color: var(--border-subtle)"
        @click="ui.openMobileLibraryPicker('set')"
      >
        <div class="flex min-w-0 items-center gap-1.5">
          <FolderOpen class="h-3.5 w-3.5 shrink-0" style="color: var(--accent)" />
          <span class="truncate text-xs font-semibold" style="color: var(--text-primary)">
            {{ activeSetRecord ? entityName(activeSetRecord.name) : (isEn ? 'All Cases' : '全部状态') }}
          </span>
        </div>
        <div class="flex shrink-0 items-center gap-1">
          <span class="font-mono text-[10.5px] font-medium tabular-nums" style="color: var(--text-muted)">
            {{ activeSetCount }}
          </span>
          <ChevronDown
            class="h-3 w-3 shrink-0 transition-transform duration-200"
            :class="ui.mobileLibraryPicker === 'set' ? 'rotate-180' : ''"
            style="color: var(--text-muted)"
          />
        </div>
      </button>
    </div>

    <!-- Secondary Modal #1: Cube Mode Picker (2x2 / 3x3 / 4x4) -->
    <Teleport to="body">
      <Transition :css="false" v-bind="modalMorphHooks">
        <div
          v-if="ui.mobileLibraryPicker === 'mode'"
          data-testid="mobile-mode-modal"
          class="fixed inset-0 z-[120] flex items-center justify-center bg-black/52 px-4 py-6"
          @click.self="ui.closeMobileLibraryPicker()"
        >
          <div
            class="cb-glass-modal flex w-full max-w-sm flex-col overflow-hidden rounded-[22px] border shadow-2xl"
            style="background: var(--bg-surface); border-color: var(--border-subtle)"
          >
            <div class="flex items-center justify-between gap-2 border-b px-4 py-3.5" style="border-color: var(--border-subtle)">
              <div class="flex items-center gap-2">
                <Box class="h-4 w-4" style="color: var(--accent)" />
                <h2 class="text-sm font-semibold" style="color: var(--text-primary)">
                  {{ isEn ? 'Cube Order' : '选择魔方阶数' }}
                </h2>
              </div>
              <button
                type="button"
                data-testid="mobile-mode-modal-close"
                :aria-label="isEn ? 'Close' : '关闭'"
                class="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border transition-colors hover:bg-black/5 dark:hover:bg-white/10"
                style="border-color: var(--border-subtle); color: var(--text-secondary)"
                @click="ui.closeMobileLibraryPicker()"
              >
                <X class="h-4 w-4" />
              </button>
            </div>

            <div class="p-4">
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
                  class="relative flex h-16 cursor-pointer select-none flex-col items-center justify-center gap-1 rounded-xl border transition-colors"
                  :style="
                    modeStore.currentMode === mode
                      ? { background: 'transparent', borderColor: 'var(--border-subtle)', color: 'var(--accent)' }
                      : { background: 'var(--bg-surface-muted)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }
                  "
                  @click="switchMode(mode)"
                >
                  <span
                    v-if="modeStore.currentMode === mode"
                    aria-hidden="true"
                    data-glass-highlight=""
                    class="cb-glass-active-tab pointer-events-none absolute inset-0 rounded-xl"
                  />
                  <span class="relative z-20 font-mono text-base font-bold">{{ MODE_SHORT_LABELS[mode] }}</span>
                  <span class="relative z-20 text-[10.5px] opacity-75">
                    {{ isEn ? `${mode} Cube` : MODE_LABELS[mode].split(' ')[0] }}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>

    <!-- Secondary Modal #2: Algorithm Systems (+ CFOP F2L / OLL / PLL Stages) -->
    <Teleport to="body">
      <Transition :css="false" v-bind="modalMorphHooks">
        <div
          v-if="ui.mobileLibraryPicker === 'method'"
          data-testid="mobile-method-modal"
          class="fixed inset-0 z-[120] flex items-center justify-center bg-black/52 px-4 py-6"
          style="
            padding-top: max(1.25rem, calc(var(--cb-safe-top, env(safe-area-inset-top, 0px)) + 0.65rem));
            padding-bottom: max(1.25rem, calc(var(--cb-safe-bottom, env(safe-area-inset-bottom, 0px)) + 0.65rem));
          "
          @click.self="ui.closeMobileLibraryPicker()"
        >
          <div
            class="cb-glass-modal flex max-h-[82dvh] w-full max-w-md flex-col overflow-hidden rounded-[22px] border shadow-2xl"
            style="background: var(--bg-surface); border-color: var(--border-subtle)"
          >
            <div class="flex shrink-0 items-center justify-between gap-2 border-b px-4 py-3.5" style="border-color: var(--border-subtle)">
              <div class="flex items-center gap-2">
                <Layers class="h-4 w-4" style="color: var(--accent)" />
                <h2 class="text-sm font-semibold" style="color: var(--text-primary)">
                  {{ isEn ? 'Algorithm Systems' : '选择公式体系' }}
                </h2>
              </div>
              <button
                type="button"
                data-testid="mobile-method-modal-close"
                :aria-label="isEn ? 'Close' : '关闭'"
                class="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border transition-colors hover:bg-black/5 dark:hover:bg-white/10"
                style="border-color: var(--border-subtle); color: var(--text-secondary)"
                @click="ui.closeMobileLibraryPicker()"
              >
                <X class="h-4 w-4" />
              </button>
            </div>

            <div class="cb-scroll min-h-0 flex-1 space-y-4 overflow-y-auto overflow-x-hidden p-4">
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
                  class="relative flex min-h-[46px] cursor-pointer select-none items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition-colors"
                  :style="
                    activeMethodKey === entry.key
                      ? { background: 'transparent', borderColor: 'var(--border-subtle)', color: 'var(--accent)' }
                      : { background: 'var(--bg-surface-muted)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }
                  "
                  @click="selectMethodEntry(entry)"
                >
                  <span
                    v-if="activeMethodKey === entry.key"
                    aria-hidden="true"
                    data-glass-highlight=""
                    class="cb-glass-active-tab pointer-events-none absolute inset-0 rounded-xl"
                  />
                  <div class="relative z-20 flex min-w-0 items-center gap-2">
                    <span class="h-2.5 w-2.5 shrink-0 rounded-full" :style="{ backgroundColor: entry.color }" />
                    <span class="truncate text-xs font-semibold">{{ entry.label }}</span>
                  </div>
                  <span class="relative z-20 shrink-0 font-mono text-[10.5px] opacity-75">
                    {{ getEntryProgress(entry).mastered }}/{{ getEntryProgress(entry).total }}
                  </span>
                </button>
              </div>

              <!-- CFOP Stage Picker (F2L / OLL / PLL) inside the Method Modal -->
              <div v-if="isCfopActive && cfopModules.length > 1" class="border-t pt-3.5" style="border-color: var(--border-subtle)">
                <div class="mb-2 text-[11px] font-semibold" style="color: var(--text-muted)">
                  {{ isEn ? 'CFOP Stage' : '选择 CFOP 阶段' }}
                </div>
                <div
                  data-testid="mobile-cfop-stage-strip"
                  role="radiogroup"
                  aria-orientation="horizontal"
                  :aria-label="isEn ? 'CFOP Stages' : 'CFOP 阶段'"
                  data-glass-host=""
                  class="relative grid gap-2"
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
                    class="relative flex h-12 cursor-pointer select-none flex-col items-center justify-center gap-0.5 rounded-xl border px-2 transition-colors"
                    :style="
                      library.selectedModuleId === mod.id
                        ? { background: 'transparent', borderColor: 'var(--border-subtle)', color: 'var(--accent)', fontWeight: 700 }
                        : { background: 'var(--bg-surface-muted)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }
                    "
                    @click="selectModule(mod.id!, true)"
                  >
                    <span
                      v-if="library.selectedModuleId === mod.id"
                      aria-hidden="true"
                      data-glass-highlight=""
                      class="cb-glass-active-tab pointer-events-none absolute inset-0 rounded-xl"
                    />
                    <div class="relative z-20 flex items-center gap-1.5 text-xs font-semibold">
                      <span class="h-1.5 w-1.5 rounded-full" :style="{ backgroundColor: mod.color }" />
                      <span>{{ entityName(mod.name) }}</span>
                    </div>
                    <span class="relative z-20 font-mono text-[10px] opacity-75">
                      {{ library.getModuleProgress(mod.id!).mastered }}/{{ library.getModuleProgress(mod.id!).total }}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>

    <!-- Secondary Modal #3: State Sets / Sub-groups -->
    <Teleport to="body">
      <Transition :css="false" v-bind="modalMorphHooks">
        <div
          v-if="ui.mobileLibraryPicker === 'set'"
          data-testid="mobile-set-modal"
          class="fixed inset-0 z-[120] flex items-center justify-center bg-black/52 px-4 py-6"
          style="
            padding-top: max(1.25rem, calc(var(--cb-safe-top, env(safe-area-inset-top, 0px)) + 0.65rem));
            padding-bottom: max(1.25rem, calc(var(--cb-safe-bottom, env(safe-area-inset-bottom, 0px)) + 0.65rem));
          "
          @click.self="ui.closeMobileLibraryPicker()"
        >
          <div
            class="cb-glass-modal flex max-h-[82dvh] w-full max-w-md flex-col overflow-hidden rounded-[22px] border shadow-2xl"
            style="background: var(--bg-surface); border-color: var(--border-subtle)"
          >
            <div class="flex shrink-0 items-center justify-between gap-2 border-b px-4 py-3.5" style="border-color: var(--border-subtle)">
              <div class="flex min-w-0 items-center gap-2">
                <FolderOpen class="h-4 w-4 shrink-0" style="color: var(--accent)" />
                <h2 class="truncate text-sm font-semibold" style="color: var(--text-primary)">
                  {{ isEn ? 'Case Groups' : '选择状态分组' }}
                </h2>
                <span
                  class="shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-medium"
                  style="background: var(--bg-surface-muted); color: var(--text-muted)"
                >
                  {{ activeMethodTriggerLabel }}
                </span>
              </div>
              <button
                type="button"
                data-testid="mobile-set-modal-close"
                :aria-label="isEn ? 'Close' : '关闭'"
                class="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border transition-colors hover:bg-black/5 dark:hover:bg-white/10"
                style="border-color: var(--border-subtle); color: var(--text-secondary)"
                @click="ui.closeMobileLibraryPicker()"
              >
                <X class="h-4 w-4" />
              </button>
            </div>

            <div class="cb-scroll min-h-0 flex-1 overflow-y-auto overflow-x-hidden p-4">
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
                  class="relative flex min-h-[44px] cursor-pointer select-none items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition-colors"
                  :style="
                    library.selectedSetId === s.id
                      ? { background: 'transparent', borderColor: 'var(--border-subtle)', color: 'var(--accent)', fontWeight: 600 }
                      : { background: 'var(--bg-surface-muted)', borderColor: 'var(--border-subtle)', color: 'var(--text-primary)' }
                  "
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
        </div>
      </Transition>
    </Teleport>
  </div>
</template>
