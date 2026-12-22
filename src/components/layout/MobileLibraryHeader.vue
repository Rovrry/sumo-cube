<script setup lang="ts">
import { computed, nextTick, onMounted } from 'vue'
import { Info, Search } from 'lucide-vue-next'
import appIconUrl from '@/assets/app-icon.png'
import GlassLens from '@/components/common/GlassLens.vue'
import PixelThemeToggle from '@/components/common/PixelThemeToggle.vue'
import { ALL_MODES, MODE_SHORT_LABELS } from '@/config/cubeModes'
import { useI18n } from '@/i18n'
import { useCubeModeStore } from '@/stores/cubeModeStore'
import { useLibraryStore } from '@/stores/libraryStore'
import { useSettingStore } from '@/stores/settingStore'
import { useUiStore } from '@/stores/uiStore'
import { triggerMobileHaptic, useViewportLayout } from '@/utils/mobileEnv'
import { resolveNextThemeMode, runLiquidThemeSweep, warmLiquidThemeSweep } from '@/utils/themeTransition'
import type { CubeMode } from '@/types/domain'

const { isEn, entityName, toggleLocale } = useI18n()
const modeStore = useCubeModeStore()
const library = useLibraryStore()
const settings = useSettingStore()
const ui = useUiStore()
const { isNarrowPhone } = useViewportLayout()

const glassDisabled = computed(() => false)

const activeModuleSets = computed(() =>
  library.selectedModuleId ? library.getSetsByModule(library.selectedModuleId) : []
)

const methodsLayoutKey = computed(() => library.modules.map((m) => m.id ?? '').join(','))
const setsLayoutKey = computed(() => activeModuleSets.value.map((s) => s.id ?? '').join(','))

async function switchMode(mode: CubeMode) {
  if (modeStore.currentMode === mode) return
  void triggerMobileHaptic('light')
  modeStore.setMode(mode)
  await library.loadMode(mode)
  ui.closeMobileDetail()
}

function selectModule(moduleId: number) {
  void triggerMobileHaptic('light')
  library.selectedModuleId = moduleId
  const modSets = library.getSetsByModule(moduleId)
  const defaultSet = modSets.find((s) => s.type === 'builtIn') ?? modSets[0]
  library.selectedSetId = defaultSet?.id ?? null
  const firstState = defaultSet?.id ? library.getStatesBySet(defaultSet.id)[0] : undefined
  library.selectedStateId = firstState?.id ?? null
  ui.closeMobileDetail()
}

function selectSet(setId: number) {
  void triggerMobileHaptic('light')
  library.selectedSetId = setId
  const firstState = library.getStatesBySet(setId)[0]
  library.selectedStateId = firstState?.id ?? null
  ui.closeMobileDetail()
}

function lockHorizontalScroll(event: Event) {
  const el = event.currentTarget as HTMLElement | null
  if (el && el.scrollTop !== 0) {
    el.scrollTop = 0
  }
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
</script>

<template>
  <div
    data-testid="mobile-library-header"
    class="cb-toolbar flex shrink-0 flex-col border-b"
    :class="isNarrowPhone ? 'gap-2 px-3 pb-2.5' : 'gap-2 px-3.5 pb-2.5'"
    style="border-color: var(--border-subtle)"
  >
    <!-- Row 1: Brand + 2x2/3x3/4x4 Liquid Glass Switcher + Quick Actions -->
    <div class="flex items-center justify-between" :class="isNarrowPhone ? 'gap-2' : 'gap-2.5'">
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
          :class="isNarrowPhone ? 'h-10 w-10 rounded-[12px]' : 'h-9 w-9 rounded-xl'"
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

      <!-- Cube Mode Liquid Glass Segmented Pill -->
      <div
        role="radiogroup"
        aria-orientation="horizontal"
        :aria-label="isEn ? 'Cube Mode' : '魔方阶数'"
        data-glass-host=""
        class="cb-segmented inline-flex shrink-0 items-center gap-0.5 rounded-xl p-0.5"
        style="--cb-segmented-inactive-color: var(--text-secondary)"
      >
        <GlassLens
          :value="modeStore.currentMode"
          orientation="horizontal"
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
          class="relative cursor-pointer select-none rounded-lg font-semibold transition-colors"
          :class="isNarrowPhone ? 'min-h-[32px] px-2.5 text-[12px]' : 'min-h-[32px] px-3 text-xs'"
          :style="
            modeStore.currentMode === mode
              ? { color: 'var(--accent)', fontWeight: 700 }
              : { color: 'var(--text-secondary)' }
          "
          @click="switchMode(mode)"
        >
          <span
            v-if="modeStore.currentMode === mode"
            aria-hidden="true"
            data-glass-highlight=""
            class="cb-glass-active-tab pointer-events-none absolute inset-0 rounded-lg"
          />
          <span class="relative z-20">{{ MODE_SHORT_LABELS[mode] }}</span>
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
        <button
          type="button"
          :aria-label="isEn ? 'Switch Language' : '切换中英文'"
          class="cb-btn-ghost flex items-center justify-center rounded-xl font-mono text-xs font-semibold"
          :class="isNarrowPhone ? 'h-8 min-w-[32px] px-1.5' : 'h-9 min-w-[36px] px-2'"
          @click="toggleLocale"
        >
          {{ isEn ? '中' : 'EN' }}
        </button>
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

    <!-- Row 2: Horizontal Scrollable Algorithm Systems with Liquid Glass Slide -->
    <div
      class="cb-hstrip-scroll w-full shrink-0 touch-pan-x overflow-x-auto overflow-y-hidden py-1"
      style="scrollbar-width: none; -webkit-overflow-scrolling: touch"
      @scroll.passive="lockHorizontalScroll"
    >
      <div
        role="radiogroup"
        aria-orientation="horizontal"
        :aria-label="isEn ? 'Algorithm Systems' : '公式体系'"
        data-glass-host=""
        data-testid="mobile-methods-strip"
        class="flex w-max min-w-full items-center gap-1.5 px-0.5"
        style="--cb-segmented-inactive-color: var(--text-secondary)"
      >
        <GlassLens
          :value="library.selectedModuleId"
          orientation="horizontal"
          :drag-select="false"
          :layout-key="methodsLayoutKey"
          :disabled="glassDisabled"
        />
        <button
          v-for="mod in library.modules"
          :key="mod.id"
          type="button"
          role="radio"
          :aria-checked="library.selectedModuleId === mod.id"
          class="relative inline-flex shrink-0 cursor-pointer select-none items-center gap-1.5 whitespace-nowrap rounded-full border text-xs font-semibold leading-none transition-colors"
          :class="isNarrowPhone ? 'min-h-[32px] px-3 py-1.5' : 'h-9 px-3.5'"
          :style="
            library.selectedModuleId === mod.id
              ? {
                  color: 'var(--accent)',
                  borderColor: glassDisabled ? 'var(--accent)' : 'transparent',
                  background: glassDisabled ? 'var(--accent-soft)' : 'transparent'
                }
              : {
                  background: 'var(--bg-surface)',
                  color: 'var(--text-secondary)',
                  borderColor: 'var(--border-subtle)'
                }
          "
          @click="selectModule(mod.id!)"
        >
          <span
            v-if="library.selectedModuleId === mod.id"
            aria-hidden="true"
            data-glass-highlight=""
            class="cb-glass-active-tab pointer-events-none absolute inset-0 rounded-full"
          />
          <span class="relative z-20 h-2 w-2 shrink-0 rounded-full" :style="{ backgroundColor: mod.color }" />
          <span class="relative z-20">{{ entityName(mod.name) }}</span>
          <span class="relative z-20 font-mono text-[10.5px] opacity-75">
            {{ library.getModuleProgress(mod.id!).mastered }}/{{ library.getModuleProgress(mod.id!).total }}
          </span>
        </button>
      </div>
    </div>

    <!-- Row 3: Horizontal Scrollable State Sets with Liquid Glass Slide -->
    <div
      v-if="activeModuleSets.length > 1"
      class="cb-hstrip-scroll w-full shrink-0 touch-pan-x overflow-x-auto overflow-y-hidden py-1"
      style="scrollbar-width: none; -webkit-overflow-scrolling: touch"
      @scroll.passive="lockHorizontalScroll"
    >
      <div
        role="radiogroup"
        aria-orientation="horizontal"
        :aria-label="isEn ? 'State Sets' : '状态集分组'"
        data-glass-host=""
        data-testid="mobile-sets-strip"
        class="flex w-max min-w-full items-center gap-1.5 px-0.5"
        style="--cb-segmented-inactive-color: var(--text-secondary)"
      >
        <GlassLens
          :value="library.selectedSetId"
          orientation="horizontal"
          :drag-select="false"
          :layout-key="setsLayoutKey"
          :disabled="glassDisabled"
        />
        <button
          v-for="s in activeModuleSets"
          :key="s.id"
          type="button"
          role="radio"
          :aria-checked="library.selectedSetId === s.id"
          class="relative inline-flex shrink-0 cursor-pointer select-none items-center gap-1.5 whitespace-nowrap rounded-lg border text-[11.5px] font-medium leading-none transition-colors"
          :class="isNarrowPhone ? 'min-h-[30px] px-2.5 py-1.5' : 'h-8 px-2.5'"
          :style="
            library.selectedSetId === s.id
              ? {
                  color: 'var(--accent)',
                  fontWeight: 600,
                  borderColor: glassDisabled ? 'var(--accent)' : 'transparent',
                  background: glassDisabled ? 'var(--accent-soft)' : 'transparent'
                }
              : {
                  background: 'var(--bg-surface-muted)',
                  color: 'var(--text-secondary)',
                  borderColor: 'var(--border-subtle)'
                }
          "
          @click="selectSet(s.id!)"
        >
          <span
            v-if="library.selectedSetId === s.id"
            aria-hidden="true"
            data-glass-highlight=""
            class="cb-glass-active-tab pointer-events-none absolute inset-0 rounded-lg"
          />
          <span class="relative z-20">{{ entityName(s.name) }}</span>
          <span class="relative z-20 font-mono text-[10px] opacity-80">{{ library.getStatesBySet(s.id!).length }}</span>
        </button>
      </div>
    </div>
  </div>
</template>
