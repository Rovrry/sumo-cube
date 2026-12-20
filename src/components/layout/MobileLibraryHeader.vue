<script setup lang="ts">
import { computed, nextTick, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { Info, Moon, Search, Sun } from 'lucide-vue-next'
import appIconUrl from '@/assets/app-icon.png'
import GlassLens from '@/components/common/GlassLens.vue'
import { ALL_MODES, MODE_SHORT_LABELS } from '@/config/cubeModes'
import { useI18n } from '@/i18n'
import { useCubeModeStore } from '@/stores/cubeModeStore'
import { useLibraryStore } from '@/stores/libraryStore'
import { useSettingStore } from '@/stores/settingStore'
import { useUiStore } from '@/stores/uiStore'
import { triggerMobileHaptic } from '@/utils/mobileEnv'
import { resolveNextThemeMode, runLiquidThemeSweep, warmLiquidThemeSweep } from '@/utils/themeTransition'
import type { CubeMode } from '@/types/domain'

const router = useRouter()
const { isEn, entityName, toggleLocale } = useI18n()
const modeStore = useCubeModeStore()
const library = useLibraryStore()
const settings = useSettingStore()
const ui = useUiStore()

const glassDisabled = computed(() => settings.themeTransitionStyle === 'classic')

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
    class="cb-toolbar shrink-0 space-y-2 border-b px-3.5 pb-2.5 pt-2.5"
    style="border-color: var(--border-subtle)"
  >
    <!-- Row 1: Brand + 2x2/3x3/4x4 Liquid Glass Switcher + Quick Actions -->
    <div class="flex items-center justify-between gap-2">
      <div class="flex min-w-0 items-center gap-2">
        <img
          :src="appIconUrl"
          :alt="isEn ? 'SuMo' : '素魔'"
          class="h-7 w-7 shrink-0 rounded-lg border object-cover"
          style="background: #ffffff; border-color: var(--border-subtle)"
        />
        <span class="truncate text-sm font-bold tracking-tight" style="color: var(--text-primary)">
          {{ isEn ? 'SuMo' : '素魔' }}
        </span>
      </div>

      <!-- Cube Mode Liquid Glass Segmented Pill -->
      <div
        role="radiogroup"
        aria-orientation="horizontal"
        :aria-label="isEn ? 'Cube Mode' : '魔方阶数'"
        data-glass-host=""
        class="cb-segmented inline-flex items-center gap-0.5 rounded-xl p-0.5"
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
          class="relative min-h-[32px] cursor-pointer select-none rounded-lg px-3 text-xs font-semibold transition-colors"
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
      <div class="flex shrink-0 items-center gap-1">
        <button
          type="button"
          data-testid="workspace-mobile-search-btn"
          :aria-label="isEn ? 'Search Cases' : '搜索公式'"
          class="cb-btn-ghost flex h-9 w-9 items-center justify-center rounded-xl"
          @click="ui.searchOpen = true"
        >
          <Search class="h-4 w-4" />
        </button>
        <button
          type="button"
          data-testid="mobile-theme-toggle"
          data-sweep-interrupt
          :aria-label="isEn ? 'Switch Theme' : '切换深浅主题'"
          class="cb-btn-ghost flex h-9 w-9 items-center justify-center rounded-xl"
          @pointerdown="(e) => warmLiquidThemeSweep(e.currentTarget as Element | null)"
          @click="toggleTheme"
        >
          <Transition name="cb-icon-spin" mode="out-in">
            <Sun v-if="settings.themeMode === 'dark'" key="sun" class="pointer-events-none h-4 w-4" />
            <Moon v-else key="moon" class="pointer-events-none h-4 w-4" />
          </Transition>
        </button>
        <button
          type="button"
          :aria-label="isEn ? 'Switch Language' : '切换中英文'"
          class="cb-btn-ghost flex h-9 min-w-[36px] items-center justify-center rounded-xl px-2 font-mono text-xs font-semibold"
          @click="toggleLocale"
        >
          {{ isEn ? '中' : 'EN' }}
        </button>
        <button
          type="button"
          :aria-label="isEn ? 'About' : '关于'"
          class="cb-btn-ghost flex h-9 w-9 items-center justify-center rounded-xl"
          @click="router.push('/about')"
        >
          <Info class="h-4 w-4" />
        </button>
      </div>
    </div>

    <!-- Row 2: Horizontal Scrollable Algorithm Systems with Liquid Glass Slide -->
    <div class="overflow-x-auto pb-0.5" style="scrollbar-width: none">
      <div
        role="radiogroup"
        aria-orientation="horizontal"
        :aria-label="isEn ? 'Algorithm Systems' : '公式体系'"
        data-glass-host=""
        data-testid="mobile-methods-strip"
        class="inline-flex min-w-full items-center gap-1.5"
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
          class="relative inline-flex h-9 shrink-0 cursor-pointer select-none items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition-colors"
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
    <div v-if="activeModuleSets.length > 1" class="overflow-x-auto pb-0.5" style="scrollbar-width: none">
      <div
        role="radiogroup"
        aria-orientation="horizontal"
        :aria-label="isEn ? 'State Sets' : '状态集分组'"
        data-glass-host=""
        data-testid="mobile-sets-strip"
        class="inline-flex min-w-full items-center gap-1.5"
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
          class="relative inline-flex h-8 shrink-0 cursor-pointer select-none items-center gap-1.5 rounded-lg border px-2.5 text-[11.5px] font-medium transition-colors"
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
